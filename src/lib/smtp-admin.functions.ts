import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clearSmtpConfigCache, getSmtpConfig, getSmtpConfigFromEnv, sendSmtpMail } from "@/lib/smtp";
import type { Database } from "@/integrations/supabase/types";

// Admin view and editing of the SMTP login. Settings saved here live in the
// smtp_settings table and win over the SMTP_* environment variables (Vercel);
// resetting deletes the saved row so the environment variables apply again.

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

const MISSING_TABLE = "Saving needs the smtp_settings table. Run supabase/migrations/20261028120000_smtp_settings.sql in the Supabase SQL editor first.";

// Everything except the passwords, which only come back from revealSmtpPassword.
export const getSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);
    clearSmtpConfigCache();
    const config = await getSmtpConfig();
    const env = process.env;
    // Shows what's set even when incomplete, so a missing piece is visible.
    const fromVercel = config?.source !== "dashboard";
    return {
      source: config?.source ?? "vercel",
      host: config?.host ?? env.SMTP_HOST ?? null,
      port: config ? String(config.port) : env.SMTP_PORT ?? null,
      user: config?.user ?? env.SMTP_USER ?? null,
      from: config?.from ?? env.SMTP_FROM ?? null,
      passwordHint: passwordHint(fromVercel ? env.SMTP_PASSWORD : config?.password),
      configured: !!config,
      vercelConfigured: !!getSmtpConfigFromEnv(),
      nurtureUser: env.SMTP_NURTURE_USER ?? null,
      nurtureHost: env.SMTP_NURTURE_HOST ?? null,
      nurturePasswordHint: passwordHint(env.SMTP_NURTURE_PASSWORD),
    };
  });

export const saveSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    accessToken: z.string().min(1),
    host: z.string().trim().min(3).max(253).regex(/^[A-Za-z0-9.-]+$/, "The server should look like email-smtp.eu-north-1.amazonaws.com"),
    port: z.coerce.number().int().min(1).max(65535),
    user: z.string().trim().min(1).max(254),
    password: z.string().max(512).optional(), // blank keeps the current password
    from: z.string().trim().min(3).max(320).refine((v) => /[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}/.test(v), "Sends as needs an email address, like hello@everconvo.com or Convo <hello@everconvo.com>"),
  }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    clearSmtpConfigCache();
    const current = await getSmtpConfig();
    const password = data.password?.trim() ? data.password.trim() : current?.password;
    if (!password) throw new Error("Enter the password.");
    const { error } = await supabaseAdmin.from("smtp_settings" as any).upsert({
      id: true,
      host: data.host,
      port: data.port,
      username: data.user,
      password,
      from_address: data.from,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    } as any);
    if (error) throw new Error(/smtp_settings/.test(error.message) ? MISSING_TABLE : error.message);
    clearSmtpConfigCache();
    console.warn(`[audit] admin ${userId} saved SMTP settings (${data.user}@${data.host}:${data.port})`);
    return { ok: true };
  });

// Deletes the saved settings so the SMTP_* environment variables apply again.
export const resetSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const { error } = await supabaseAdmin.from("smtp_settings" as any).delete().eq("id", true);
    if (error) throw new Error(error.message);
    clearSmtpConfigCache();
    console.warn(`[audit] admin ${userId} reset SMTP settings to the environment variables`);
    return { ok: true };
  });

export const revealSmtpPassword = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), account: z.enum(["main", "nurture"]) }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    console.warn(`[audit] admin ${userId} revealed the ${data.account} SMTP password`);
    clearSmtpConfigCache();
    const password = data.account === "nurture" ? process.env.SMTP_NURTURE_PASSWORD : (await getSmtpConfig())?.password ?? process.env.SMTP_PASSWORD;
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
    clearSmtpConfigCache();
    const config = await getSmtpConfig();
    const result = await sendSmtpMail({
      to,
      subject: "Convo SMTP test",
      html: `<p>This test email was sent through <b>${config?.host ?? "your SMTP server"}</b> at ${new Date().toUTCString()}.</p><p>If you can read this, Convo's email settings work.</p>`,
    });
    return { ...result, to };
  });
