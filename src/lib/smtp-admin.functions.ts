import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getSmtpConfigFromEnv, sendSmtpMail } from "@/lib/smtp";
import type { Database } from "@/integrations/supabase/types";

// Admin view of the SMTP settings the server is running with. They live in the
// host's environment variables (Vercel), so changing them still happens there.

async function assertAdmin(accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub as string;
  const { data: isAdmin } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!isAdmin) throw new Error("Not authorized");
  return userId;
}

const passwordHint = (password: string | undefined) => (password ? `••••••••${password.slice(-4)}` : null);

// Everything except the passwords, which only come back from revealSmtpPassword.
export const getSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);
    const env = process.env;
    return {
      host: env.SMTP_HOST ?? null,
      port: env.SMTP_PORT ?? null,
      user: env.SMTP_USER ?? null,
      from: env.SMTP_FROM ?? null,
      passwordHint: passwordHint(env.SMTP_PASSWORD),
      configured: !!getSmtpConfigFromEnv(),
      nurtureUser: env.SMTP_NURTURE_USER ?? null,
      nurturePasswordHint: passwordHint(env.SMTP_NURTURE_PASSWORD),
    };
  });

export const revealSmtpPassword = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), account: z.enum(["main", "nurture"]) }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    console.warn(`[audit] admin ${userId} revealed the ${data.account} SMTP password`);
    const password = data.account === "nurture" ? process.env.SMTP_NURTURE_PASSWORD : process.env.SMTP_PASSWORD;
    if (!password) throw new Error("No password is set.");
    return { password };
  });

// Sends one email through the main SMTP account to the calling admin, and
// returns the server's error message when it fails.
export const sendSmtpTestEmail = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const { data: res } = await supabaseAdmin.auth.admin.getUserById(userId);
    const to = res.user?.email;
    if (!to) throw new Error("Your account has no email address.");
    const result = await sendSmtpMail({
      to,
      subject: "Convo SMTP test",
      html: `<p>This test email was sent through <b>${process.env.SMTP_HOST ?? "your SMTP server"}</b> at ${new Date().toUTCString()}.</p><p>If you can read this, Convo's email settings work.</p>`,
    });
    return { ...result, to };
  });
