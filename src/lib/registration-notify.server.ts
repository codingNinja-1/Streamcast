import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";
import { renderTemplateEmail } from "@/lib/email-template";

// Cron task (called from /tick): email hosts about new registrations. The
// notify_host_new_registration trigger records each one as an un-emailed
// "registration" notification; everything a host got since the last tick goes
// out as one email, so a busy webinar doesn't flood their inbox.

// Don't email about registrations older than this (e.g. after an outage);
// they're marked sent and stay in the in-app bell.
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

export type Row = { id: string; user_id: string; body: string | null; created_at: string; metadata: { webinar_id?: string } | null };

export async function runRegistrationEmails(origin: string) {
  const { data } = await supabaseAdmin
    .from("notifications" as any)
    .select("id,user_id,body,created_at,metadata")
    .eq("type", "registration")
    .eq("email_sent", false)
    .not("user_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(300);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return { ok: true, emailed: 0 };

  const cutoff = Date.now() - MAX_AGE_MS;
  const byHost = new Map<string, Row[]>();
  const stale: string[] = [];
  for (const r of rows) {
    if (new Date(r.created_at).getTime() < cutoff) stale.push(r.id);
    else byHost.set(r.user_id, [...(byHost.get(r.user_id) ?? []), r]);
  }
  if (stale.length) await markSent(stale);

  let emailed = 0;
  for (const [hostId, list] of byHost) {
    // Mark first: a failed send loses one email, but a retry loop could send
    // the same email every minute.
    await markSent(list.map((r) => r.id));
    if (await emailHost(hostId, list, origin)) emailed++;
  }
  return { ok: true, emailed };
}

async function markSent(ids: string[]) {
  await supabaseAdmin
    .from("notifications" as any)
    .update({ email_sent: true, email_sent_at: new Date().toISOString() })
    .in("id", ids);
}

// Exported for retrying a failed alert from the Admin page (mail-log-retry).
export async function emailHost(hostId: string, list: Row[], origin: string) {
  const { data } = await supabaseAdmin.auth.admin.getUserById(hostId);
  const email = data.user?.email;
  if (!email) return false;
  const name = (data.user?.user_metadata as { full_name?: string } | undefined)?.full_name ?? null;

  const webinarIds = [...new Set(list.map((r) => r.metadata?.webinar_id).filter((id): id is string => !!id))];
  const { data: ws } = await supabaseAdmin.from("webinars").select("id,title").in("id", webinarIds);
  const titles = new Map(((ws ?? []) as { id: string; title: string }[]).map((w) => [w.id, w.title]));

  const n = list.length;
  const only = webinarIds.length === 1 ? titles.get(webinarIds[0]) : undefined;
  const subject = n === 1
    ? `New registration${only ? ` for "${only}"` : ""}`
    : `${n} new registrations${only ? ` for "${only}"` : ""}`;
  // The notification body already reads `Ada registered for "Title"`.
  const lines = list.map((r) => `• ${r.body ?? "Someone registered"}`).join("\n");
  const body = `${n === 1 ? "Someone just registered for your webinar." : `${n} people just registered for your webinars.`}\n\n${lines}\n\nThey'll get the confirmation and reminder emails automatically.`;
  const url = webinarIds.length === 1
    ? `${origin}/dashboard/webinars/${webinarIds[0]}?tab=registrants`
    : `${origin}/dashboard`;

  const { html } = renderTemplateEmail({
    template: { subject, body }, toName: name, vars: {}, joinUrl: url, registrationUrl: null, ctaLabel: "See registrants",
  });
  const res = await sendSmtpMail({ to: email, subject, html, log: { category: "registration_alert", userId: hostId } });
  if (!res.ok) console.error("[registration-emails]", res.error);
  return res.ok;
}
