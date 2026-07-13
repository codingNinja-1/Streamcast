import { createFileRoute } from "@tanstack/react-router";
import { runScheduler } from "./scheduler";
import { runEmailDispatcher } from "./email-dispatcher";

// Single combined endpoint for Node hosts without a native cron trigger
// (e.g. Render) — point one external pinger (cron-job.org, etc.) at this
// every minute. It runs the occurrence scheduler + email dispatcher, and
// the ping itself keeps a free-tier dyno from going to sleep.
async function handleTick(request: Request) {
  const url = new URL(request.url);
  const secret = request.headers.get("x-cron-secret") ?? url.searchParams.get("secret");
  if (secret !== process.env.CRON_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }
  const origin = `${url.protocol}//${url.host}`;
  const scheduler = await runScheduler();
  const email = await runEmailDispatcher(origin);
  return Response.json({ ok: true, scheduler, email });
}

export const Route = createFileRoute("/api/public/hooks/tick")({
  server: {
    handlers: {
      GET: ({ request }) => handleTick(request),
      POST: ({ request }) => handleTick(request),
    },
  },
});
