import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isAdminUser } from "@/lib/admin-check.server";
import { MAX_EMAIL_ATTEMPTS } from "@/lib/email-status";
import { runEmailDispatcher } from "@/routes/api/public/hooks/email-dispatcher";
import type { Database } from "@/integrations/supabase/types";

async function userIdFromToken(accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  return claims.claims.sub as string;
}

// Puts failed emails (out of attempts) back in the queue with a fresh set of
// attempts. The every-minute tick sends them, so nothing is sent here and a
// job can't go out twice by racing the tick. An email meant to go out before
// its session is skipped once that session has started: nobody should get
// "starting in 2 minutes" for a webinar that's over.
async function requeueFailed(filter: { webinarId?: string; ids?: string[] } = {}) {
  let query = supabaseAdmin
    .from("email_jobs")
    .select("id,send_at,occurrence_id,webinar_id")
    .is("sent_at", null)
    .not("error", "is", null)
    .gte("attempts", MAX_EMAIL_ATTEMPTS)
    .limit(5000);
  if (filter.webinarId) query = query.eq("webinar_id", filter.webinarId);
  if (filter.ids) query = query.in("id", filter.ids);
  const { data: jobs, error } = await query;
  if (error) throw new Error(error.message);
  if (!jobs?.length) return { requeued: 0, skipped: 0 };

  const occurrenceIds = [...new Set(jobs.map((j) => j.occurrence_id).filter((id): id is string => !!id))];
  const webinarIds = [...new Set(jobs.filter((j) => !j.occurrence_id).map((j) => j.webinar_id).filter((id): id is string => !!id))];
  const [occurrences, webinars] = await Promise.all([
    occurrenceIds.length ? supabaseAdmin.from("webinar_occurrences").select("id,starts_at").in("id", occurrenceIds) : { data: [] },
    webinarIds.length ? supabaseAdmin.from("webinars").select("id,scheduled_at").in("id", webinarIds) : { data: [] },
  ]);
  const startsAt = new Map<string, string>([
    ...(occurrences.data ?? []).map((o) => [o.id, o.starts_at] as [string, string]),
    ...(webinars.data ?? []).map((w) => [w.id, w.scheduled_at] as [string, string]),
  ]);

  const now = Date.now();
  const fresh = jobs.filter((j) => {
    const start = startsAt.get(j.occurrence_id ?? j.webinar_id ?? "");
    if (!start) return true;
    const startMs = Date.parse(start);
    return !(Date.parse(j.send_at) < startMs && startMs <= now);
  });

  const ids = fresh.map((j) => j.id);
  for (let i = 0; i < ids.length; i += 500) {
    const { error: updateError } = await supabaseAdmin
      .from("email_jobs")
      .update({ attempts: 0, error: null })
      .in("id", ids.slice(i, i + 500));
    if (updateError) throw new Error(updateError.message);
  }
  return { requeued: ids.length, skipped: jobs.length - ids.length };
}

export const retryFailedEmails = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), webinarId: z.string().uuid() }).parse)
  .handler(async ({ data }) => {
    const userId = await userIdFromToken(data.accessToken);
    const { data: webinar } = await supabaseAdmin.from("webinars").select("host_id").eq("id", data.webinarId).maybeSingle();
    if (!webinar) throw new Error("Webinar not found");
    if (webinar.host_id !== userId && !(await isAdminUser(userId))) throw new Error("Not the host");
    return requeueFailed({ webinarId: data.webinarId });
  });

// Admin only: the failed emails an admin ticked on the Admin page.
export const retrySelectedEmails = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), ids: z.array(z.string().uuid()).min(1).max(500) }).parse)
  .handler(async ({ data }) => {
    const userId = await userIdFromToken(data.accessToken);
    if (!(await isAdminUser(userId))) throw new Error("Not authorized");
    const result = await requeueFailed({ ids: data.ids });
    console.warn(`[audit] admin ${userId} re-queued ${result.requeued} selected failed emails (${result.skipped} skipped as stale)`);
    return result;
  });

// Admin only: every failed email on the platform.
export const retryAllFailedEmails = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await userIdFromToken(data.accessToken);
    if (!(await isAdminUser(userId))) throw new Error("Not authorized");
    const result = await requeueFailed();
    console.warn(`[audit] admin ${userId} re-queued ${result.requeued} failed emails (${result.skipped} skipped as stale)`);
    return result;
  });

// The Email log's "Send due emails now" button. Holds the same lock as the
// tick so a click during a tick can't pop the same jobs twice.
export const sendDueEmailsNow = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await userIdFromToken(data.accessToken);
    const { data: locked, error: lockErr } = await supabaseAdmin.rpc("try_acquire_cron_lock" as any, { _name: "tick", _ttl_seconds: 75 });
    if (!lockErr && locked !== true) return { busy: true, processed: 0 };
    try {
      const url = new URL(getRequest().url);
      const origin = process.env.PUBLIC_ORIGIN ?? `${url.protocol}//${url.host}`;
      const result = await runEmailDispatcher(origin);
      if ("error" in result) throw new Error(result.error);
      return { busy: false, processed: result.processed };
    } finally {
      if (!lockErr) await supabaseAdmin.rpc("release_cron_lock" as any, { _name: "tick" });
    }
  });
