import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { sendSmtpMail } from "@/lib/smtp";

export function naira(kobo?: number) {
  return `₦${((kobo ?? 0) / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

// Cron task: email admins any un-emailed admin-wide notifications (e.g. new
// signups; personal ones such as a host's registrations go to that host, see
// registration-notify.server.ts) and
// prune notifications past their 30-day expiry. Bounded per run for the cron
// budget. Called from the /tick hook.
export async function runAdminNotifications() {
  const nowIso = new Date().toISOString();
  await supabaseAdmin.from("notifications").delete().lt("expires_at", nowIso);

  const { data } = await supabaseAdmin
    .from("notifications")
    .select("id,title,body")
    .eq("email_sent", false)
    .is("user_id", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true })
    .limit(10);
  const list = (data ?? []) as { id: string; title: string; body: string | null }[];
  let emailed = 0;
  for (const n of list) {
    await notifyAdmins(`🔔 Convo: ${n.title}`, `<p><b>${n.title}</b></p>${n.body ? `<p>${n.body}</p>` : ""}`);
    await supabaseAdmin
      .from("notifications")
      .update({ email_sent: true, email_sent_at: new Date().toISOString() })
      .eq("id", n.id);
    emailed++;
  }
  return { ok: true, emailed };
}

// Record an in-app admin notification (shown in the notification panel; auto
// expires after 30 days). Pass emailed:true when the caller already emailed it
// so the cron's notification emailer doesn't send it again. Best-effort.
export async function createAdminNotification(opts: {
  type: string; title: string; body?: string; metadata?: Record<string, unknown>; emailed?: boolean;
  userId?: string | null; // recipient — omit/null for admin-wide, set for a personal notification
}) {
  try {
    await supabaseAdmin.from("notifications").insert({
      user_id: opts.userId ?? null,
      type: opts.type,
      title: opts.title,
      body: opts.body ?? null,
      metadata: (opts.metadata ?? null) as Json,
      email_sent: opts.emailed ?? false,
      email_sent_at: opts.emailed ? new Date().toISOString() : null,
    });
  } catch (err) {
    console.error("[createAdminNotification]", err);
  }
}

// Email every admin about a payment/event. Recipients come from user_roles
// (role=admin) → their auth email, plus ADMIN_NOTIFY_EMAIL if set. Best-effort:
// never throws, so a mail hiccup can't break payment processing.
export async function notifyAdmins(subject: string, html: string) {
  try {
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin");
    const ids = ((roles ?? []) as { user_id: string }[]).map((r) => r.user_id);
    const emails = new Set<string>();
    for (const id of ids) {
      const { data } = await supabaseAdmin.auth.admin.getUserById(id);
      if (data.user?.email) emails.add(data.user.email);
    }
    if (process.env.ADMIN_NOTIFY_EMAIL) emails.add(process.env.ADMIN_NOTIFY_EMAIL);
    await Promise.all([...emails].map((to) => sendSmtpMail({ to, subject, html, log: { category: "admin_alert" } })));
  } catch (err) {
    console.error("[notifyAdmins]", err);
  }
}
