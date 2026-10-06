import { createFileRoute } from "@tanstack/react-router";
import { runScheduler } from "./scheduler";
import { runEmailDispatcher } from "./email-dispatcher";
import { runRecordingCleanup } from "@/lib/recording-cleanup.functions";
import { runTranscriptHarvest } from "@/lib/mux.functions";
import { runAdminNotifications } from "@/lib/admin-notify";
import { runTransferRenewals } from "@/lib/pro-transfer.server";
import { runNurture } from "@/lib/nurture.server";

// Single combined endpoint for Node hosts without a native cron trigger
// (e.g. Render) — point one external pinger (cron-job.org, etc.) at this
// every minute. It runs the occurrence scheduler, email dispatcher, and
// free-tier recording cleanup; the ping itself keeps a free-tier dyno from
// going to sleep.
async function handleTick(request: Request) {
  const url = new URL(request.url);
  const secret = request.headers.get("x-cron-secret") ?? url.searchParams.get("secret");
  if (secret !== process.env.CRON_SECRET) {
    console.warn(`[auth-fail] tick: bad cron secret from ${request.headers.get("x-forwarded-for") ?? "unknown"}`);
    return new Response("Unauthorized", { status: 401 });
  }
  // Build email links from the canonical branded domain (PUBLIC_ORIGIN) rather
  // than whatever host the cron pinger happened to hit, so links are always
  // https://everconvo.com regardless of which URL triggered the tick.
  const origin = process.env.PUBLIC_ORIGIN ?? `${url.protocol}//${url.host}`;
  // Run the three tasks concurrently (they touch different tables) so the tick's
  // total time is ~the slowest task, not the sum — the sequential version was
  // overrunning the external cron's request timeout. Each is isolated so a slow
  // one can't discard the others' results.
  const [scheduler, email, cleanup, transcripts, notifications, renewals, nurture] = await Promise.all([
    runScheduler().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runEmailDispatcher(origin).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runRecordingCleanup().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runTranscriptHarvest().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runAdminNotifications().catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runTransferRenewals(origin).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
    runNurture(origin).catch((e) => ({ error: e instanceof Error ? e.message : String(e) })),
  ]);
  return Response.json({ ok: true, scheduler, email, cleanup, transcripts, notifications, renewals, nurture });
}

export const Route = createFileRoute("/api/public/hooks/tick")({
  server: {
    handlers: {
      GET: ({ request }) => handleTick(request),
      POST: ({ request }) => handleTick(request),
    },
  },
});
