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

// Puts a webinar's failed emails (out of attempts) back in the queue with a
// fresh set of attempts. The every-minute tick sends them, so nothing is sent here and a
// job can't go out twice by racing the tick.
export const retryFailedEmails = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), webinarId: z.string().uuid() }).parse)
  .handler(async ({ data }) => {
    const userId = await userIdFromToken(data.accessToken);
    const { data: webinar } = await supabaseAdmin.from("webinars").select("host_id").eq("id", data.webinarId).maybeSingle();
    if (!webinar) throw new Error("Webinar not found");
    if (webinar.host_id !== userId && !(await isAdminUser(userId))) throw new Error("Not the host");

    const { data: requeued, error } = await supabaseAdmin
      .from("email_jobs")
      .update({ attempts: 0, error: null })
      .eq("webinar_id", data.webinarId)
      .is("sent_at", null)
      .not("error", "is", null)
      .gte("attempts", MAX_EMAIL_ATTEMPTS)
      .select("id");
    if (error) throw new Error(error.message);
    return { requeued: requeued?.length ?? 0 };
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
