import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";
import { renderTemplateEmail } from "@/lib/email-template";

// Emails for Convo Bill accounts (bill.everconvo.com): email confirmation and
// password reset. The bill_* database functions queue them in bill_outbox;
// this sends them, from the /tick cron and right away when the Bill site
// pings /api/public/bill-mail after a sign-up. The link holds a one-time
// token, so it's cleared from the row once the email is out.

type OutRow = { id: number; to_email: string; to_name: string | null; kind: "confirm" | "reset"; link: string | null };

const COPY = {
  confirm: {
    subject: "Confirm your email to download your invoice",
    body: "Thanks for using Convo Bill. Confirm your email address and your invoice is ready to download or share.\n\nThe link works for 2 days. If you didn't sign up, you can ignore this email.",
    cta: "Confirm my email",
  },
  reset: {
    subject: "Reset your Convo Bill password",
    body: "Someone (hopefully you) asked to reset the password for your Convo Bill account. Use the button below to choose a new one.\n\nThe link works for 1 hour. If you didn't ask for this, you can ignore this email; your password stays the same.",
    cta: "Choose a new password",
  },
} as const;

export async function runBillOutbox(limit = 20) {
  const { data, error } = await supabaseAdmin
    .from("bill_outbox" as any)
    .select("id,to_email,to_name,kind,link")
    .is("sent_at", null)
    .is("error", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`bill_outbox: ${error.message}`);
  let sent = 0, failed = 0;
  for (const row of (data ?? []) as unknown as OutRow[]) {
    // Claim the row first so an overlapping run can't send it twice.
    const { data: claimed } = await supabaseAdmin
      .from("bill_outbox" as any).update({ sent_at: new Date().toISOString() }).eq("id", row.id).is("sent_at", null).select("id");
    if (!Array.isArray(claimed) || !claimed.length || !row.link) continue;
    const copy = COPY[row.kind];
    const { subject, html } = renderTemplateEmail({
      template: { subject: copy.subject, body: copy.body }, toName: row.to_name, vars: {}, joinUrl: row.link, registrationUrl: null, ctaLabel: copy.cta,
    });
    const r = await sendSmtpMail({ to: row.to_email, subject, html, fromName: "Convo Bill", log: { category: "bill" } });
    if (r.ok) sent++; else failed++;
    await supabaseAdmin.from("bill_outbox" as any).update({ link: null, error: r.ok ? null : (r.error ?? "send failed").slice(0, 500) }).eq("id", row.id);
  }
  return { ok: true, sent, failed };
}
