import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";

export function naira(kobo?: number) {
  return `₦${((kobo ?? 0) / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

// Email every admin about a payment/event. Recipients come from user_roles
// (role=admin) → their auth email, plus ADMIN_NOTIFY_EMAIL if set. Best-effort:
// never throws, so a mail hiccup can't break payment processing.
export async function notifyAdmins(subject: string, html: string) {
  try {
    const { data: roles } = await supabaseAdmin
      .from("user_roles" as any)
      .select("user_id")
      .eq("role", "admin");
    const ids = ((roles ?? []) as { user_id: string }[]).map((r) => r.user_id);
    const emails = new Set<string>();
    for (const id of ids) {
      const { data } = await supabaseAdmin.auth.admin.getUserById(id);
      if (data.user?.email) emails.add(data.user.email);
    }
    if (process.env.ADMIN_NOTIFY_EMAIL) emails.add(process.env.ADMIN_NOTIFY_EMAIL);
    await Promise.all([...emails].map((to) => sendSmtpMail({ to, subject, html })));
  } catch (err) {
    console.error("[notifyAdmins]", err);
  }
}
