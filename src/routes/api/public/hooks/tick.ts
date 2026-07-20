import { createFileRoute } from "@tanstack/react-router";
import { runScheduler } from "./scheduler";
import { runEmailDispatcher } from "./email-dispatcher";
import { runRecordingCleanup } from "@/lib/recording-cleanup.functions";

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
  const scheduler = await runScheduler();
  const email = await runEmailDispatcher(origin);
  const cleanup = await runRecordingCleanup();
  return Response.json({ ok: true, scheduler, email, cleanup });
}

export const Route = createFileRoute("/api/public/hooks/tick")({
  server: {
    handlers: {
      GET: ({ request }) => handleTick(request),
      POST: ({ request }) => handleTick(request),
    },
  },
});
