import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runScheduler } from "./scheduler";
import { runEmailDispatcher } from "./email-dispatcher";
import { runRecordingCleanup } from "@/lib/recording-cleanup.functions";
import { runTranscriptHarvest, runPendingVideoUploads } from "@/lib/mux.functions";
import { runAdminNotifications } from "@/lib/admin-notify";
import { runRegistrationEmails } from "@/lib/registration-notify.server";
import { runTransferRenewals } from "@/lib/pro-transfer.server";
import { runAutomationPauses } from "@/lib/automation-pause.server";
import { runNurture } from "@/lib/nurture.server";
import { runViewerBoosts } from "@/lib/viewer-boosts.server";
import { runBillOutbox } from "@/lib/bill-mail.server";

// Single combined endpoint pinged every minute by an external cron
// (cron-job.org). The pinger only waits ~30s, but on busy minutes (sessions
// starting → a batch of live_now emails over SMTP) the work takes longer, so
// the pinger logged "Timeout" even though the work carried on.
//
// Now: authenticate, hand the work to the platform's waitUntil, and reply 202
// immediately. The work keeps running in the background up to the function's
// maxDuration (60s in vercel.json). A DB lock stops a slow tick overlapping
// the next one, which previously could pop the same email jobs twice and send
// duplicate emails.

const LOCK_NAME = "tick";
// Longer than vercel.json maxDuration (60s), so a tick killed at the limit
// can't leave the lock free while it is still running.
const LOCK_TTL_SECONDS = 75;
// Soft budget: log a warning if the background run gets close to the limit.
const SOFT_BUDGET_MS = 50_000;

// Vercel exposes waitUntil on a request-scoped context under this symbol
// (it's what @vercel/functions reads internally) — used directly so no new
// dependency is needed. On long-lived Node hosts it's absent, and a floating
// promise is fine there because the process stays up.
function waitUntil(promise: Promise<unknown>) {
  const ctx = (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.();
  if (ctx?.waitUntil) {
    ctx.waitUntil(promise);
  } else {
    void promise;
  }
}

function settle<T>(p: Promise<T>) {
  return p.catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
}

async function acquireLock(): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("try_acquire_cron_lock" as any, {
    _name: LOCK_NAME,
    _ttl_seconds: LOCK_TTL_SECONDS,
  });
  if (error) {
    // Migration not applied yet → run unlocked rather than stop all automation.
    console.warn("[tick] lock unavailable, running unlocked:", error.message);
    return true;
  }
  return data === true;
}

async function releaseLock() {
  const { error } = await supabaseAdmin.rpc("release_cron_lock" as any, { _name: LOCK_NAME });
  if (error) console.warn("[tick] lock release failed:", error.message);
}

async function runTick(origin: string) {
  const startedAt = Date.now();
  if (!(await acquireLock())) {
    console.log("[tick] previous tick still running, skipping this one");
    return;
  }
  const warn = setTimeout(
    () => console.warn(`[tick] still running after ${SOFT_BUDGET_MS / 1000}s — close to the 60s limit`),
    SOFT_BUDGET_MS,
  );
  try {
    // Tasks touch different tables, so run concurrently; each is isolated so a
    // slow or failing one can't discard the others' results.
    const [scheduler, email, cleanup, transcripts, notifications, registrations, renewals, nurture, boosts, bill, pauses, videos] = await Promise.all([
      settle(runScheduler()),
      settle(runEmailDispatcher(origin)),
      settle(runRecordingCleanup()),
      settle(runTranscriptHarvest()),
      settle(runAdminNotifications()),
      settle(runRegistrationEmails(origin)),
      settle(runTransferRenewals(origin)),
      settle(runNurture(origin)),
      settle(runViewerBoosts(origin)),
      settle(runBillOutbox()),
      settle(runAutomationPauses(origin)),
      settle(runPendingVideoUploads()),
    ]);
    const result = { scheduler, email, cleanup, transcripts, notifications, registrations, renewals, nurture, boosts, bill, pauses, videos };
    const ms = Date.now() - startedAt;
    const failed = Object.entries(result).filter(([, r]) => r && typeof r === "object" && "error" in r);
    if (failed.length) console.error(`[tick] ${ms}ms, task errors:`, JSON.stringify(Object.fromEntries(failed)));
    else console.log(`[tick] ok in ${ms}ms`, JSON.stringify(result));
  } finally {
    clearTimeout(warn);
    await releaseLock();
  }
}

async function handleTick(request: Request) {
  const url = new URL(request.url);
  const secret = request.headers.get("x-cron-secret") ?? url.searchParams.get("secret");
  if (secret !== process.env.CRON_SECRET) {
    console.warn(`[auth-fail] tick: bad cron secret from ${request.headers.get("x-forwarded-for") ?? "unknown"}`);
    return new Response("Unauthorized", { status: 401 });
  }
  // Build email links from the canonical branded domain (PUBLIC_ORIGIN) rather
  // than whatever host the cron pinger happened to hit.
  const origin = process.env.PUBLIC_ORIGIN ?? `${url.protocol}//${url.host}`;

  waitUntil(runTick(origin).catch((e) => console.error("[tick] crashed:", e)));
  return Response.json({ ok: true, accepted: true }, { status: 202 });
}

export const Route = createFileRoute("/api/public/hooks/tick")({
  server: {
    handlers: {
      GET: ({ request }) => handleTick(request),
      POST: ({ request }) => handleTick(request),
    },
  },
});
