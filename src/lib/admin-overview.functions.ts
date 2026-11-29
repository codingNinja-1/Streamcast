import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertStaff } from "@/lib/admin-users.functions";
import { MAX_EMAIL_ATTEMPTS } from "@/lib/email-status";

// Everything the admin page's Overview, Webinars and Emails tabs show, read
// with the service role so Support (who has no row-level access to other
// hosts' data) sees the same lists as admins. Registrations come back as ids
// only: the page just counts them.
// The database returns at most 1000 rows per request, so read big tables in pages.
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const size = 1000, rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < size) return { data: rows, error: null };
  }
}

export const getAdminOverview = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertStaff(data.accessToken);

    // Each email state is its own query with an exact count: one "latest 500"
    // list filled up with upcoming reminders and hid every sent and failed email.
    const jobCols = "id,kind,to_email,send_at,sent_at,error,attempts,webinar_id";
    const [webinarsRes, profilesRes, registrationsRes, occurrencesRes, pendingRes, sentRes, failedRes, subsRes, pausedRes] = await Promise.all([
      supabaseAdmin.from("webinars").select("id,title,status,host_id,is_automated,scheduled_at,created_at").order("created_at", { ascending: false }),
      supabaseAdmin.from("profiles").select("id,display_name,created_at"),
      allRows((from, to) => supabaseAdmin.from("registrations").select("id,webinar_id").order("id").range(from, to)),
      allRows((from, to) => supabaseAdmin.from("webinar_occurrences").select("id,webinar_id,starts_at,status").in("status", ["live", "scheduled"]).order("starts_at", { ascending: true }).order("id").range(from, to)),
      // Waiting to send, including ones still being retried.
      supabaseAdmin.from("email_jobs").select(jobCols, { count: "exact" }).is("sent_at", null).or(`error.is.null,attempts.lt.${MAX_EMAIL_ATTEMPTS}`).order("send_at", { ascending: true }).limit(200),
      supabaseAdmin.from("email_jobs").select(jobCols, { count: "exact" }).not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(200),
      supabaseAdmin.from("email_jobs").select(jobCols, { count: "exact" }).is("sent_at", null).not("error", "is", null).gte("attempts", MAX_EMAIL_ATTEMPTS).order("send_at", { ascending: false }).limit(200),
      supabaseAdmin.from("subscriptions" as any).select("user_id,status,current_period_end,created_at"),
      // Automated webinars paused because their host's Pro ended.
      supabaseAdmin.from("webinars").select("id").not("automation_paused_at" as any, "is", null),
    ]);
    for (const r of [webinarsRes, profilesRes, registrationsRes, occurrencesRes, pendingRes, sentRes, failedRes, subsRes]) {
      if (r.error) throw new Error(r.error.message);
    }
    return {
      webinars: (webinarsRes.data ?? []) as { id: string; title: string; status: string; host_id: string; is_automated: boolean; scheduled_at: string | null; created_at: string }[],
      profiles: (profilesRes.data ?? []) as { id: string; display_name: string | null; created_at: string }[],
      registrations: (registrationsRes.data ?? []) as { id: string; webinar_id: string }[],
      occurrences: (occurrencesRes.data ?? []) as { id: string; webinar_id: string; starts_at: string; status: string }[],
      emails: {
        pending: { rows: pendingRes.data ?? [], count: pendingRes.count ?? 0 },
        sent: { rows: sentRes.data ?? [], count: sentRes.count ?? 0 },
        failed: { rows: failedRes.data ?? [], count: failedRes.count ?? 0 },
      },
      subscriptions: (subsRes.data ?? []) as unknown as { user_id: string; status: string; current_period_end: string | null; created_at: string }[],
      // The paused column may not exist yet; then nothing is paused.
      pausedIds: ((pausedRes.data ?? []) as { id: string }[]).map((w) => w.id),
    };
  });
