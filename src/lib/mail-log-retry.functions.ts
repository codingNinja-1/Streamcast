import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isAdminUser } from "@/lib/admin-check.server";
import { sendSmtpMail, type MailCategory } from "@/lib/smtp";
import { emailHost, type Row as RegistrationRow } from "@/lib/registration-notify.server";
import type { Database } from "@/integrations/supabase/types";

type LogRow = {
  id: string;
  category: MailCategory;
  to_email: string;
  user_id: string | null;
  subject: string | null;
  mailbox: string | null;
  created_at: string;
  resend: { html: string; account?: "nurture"; fromName?: string; headers?: Record<string, string> } | null;
};

async function adminId(accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub as string;
  if (!(await isAdminUser(userId))) throw new Error("Not authorized");
  return userId;
}

// Sends failed host and admin emails (mail_log rows) again. A failed send
// keeps its content, so it goes out as it was. A new-registration alert from
// before the log existed is rebuilt from its registration notifications.
// Anything else from that time can't be rebuilt and is skipped. Each retry is
// logged as a new row; the old row is stamped retried_at so it isn't resent twice.
export const retryFailedMail = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), ids: z.array(z.string().uuid()).min(1).max(200) }).parse)
  .handler(async ({ data }) => {
    const userId = await adminId(data.accessToken);
    const { data: rows, error } = await supabaseAdmin
      .from("mail_log" as any)
      .select("id,category,to_email,user_id,subject,mailbox,created_at,resend")
      .in("id", data.ids)
      .eq("ok", false)
      .is("retried_at", null);
    if (error) throw new Error(/resend|retried_at/.test(error.message) ? "Run supabase/migrations/20261028180000_email_delivery_tracking.sql in the Supabase SQL editor first." : error.message);

    const url = new URL(getRequest().url);
    const origin = process.env.PUBLIC_ORIGIN ?? `${url.protocol}//${url.host}`;
    let sent = 0, failed = 0, skipped = 0;

    for (const row of (rows ?? []) as unknown as LogRow[]) {
      let ok: boolean | null = null;
      if (row.resend?.html) {
        const r = await sendSmtpMail({
          to: row.to_email,
          subject: row.subject ?? "",
          html: row.resend.html,
          account: row.resend.account,
          fromName: row.resend.fromName,
          headers: row.resend.headers,
          log: { category: row.category, userId: row.user_id },
        });
        ok = r.ok;
      } else if (row.category === "registration_alert" && row.mailbox === "history" && row.user_id) {
        const { data: notes } = await supabaseAdmin
          .from("notifications" as any)
          .select("id,user_id,body,created_at,metadata")
          .eq("type", "registration")
          .eq("user_id", row.user_id)
          .eq("email_sent_at", row.created_at);
        const list = (notes ?? []) as unknown as RegistrationRow[];
        if (list.length) ok = await emailHost(row.user_id, list, origin);
      }

      if (ok === null) {
        skipped++;
        continue;
      }
      if (ok) sent++; else failed++;
      await supabaseAdmin.from("mail_log" as any).update({ retried_at: new Date().toISOString() }).eq("id", row.id);
    }

    const alreadyRetried = data.ids.length - (rows?.length ?? 0);
    console.warn(`[audit] admin ${userId} retried failed emails: ${sent} sent, ${failed} failed, ${skipped} skipped`);
    return { sent, failed, skipped: skipped + alreadyRetried };
  });
