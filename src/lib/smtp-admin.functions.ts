import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { clearSmtpConfigCache, getSmtpConfig, getSmtpConfigFromEnv, sendSmtpMail, type SmtpAccount } from "@/lib/smtp";
import type { Database } from "@/integrations/supabase/types";

// Admin view and editing of the SMTP logins: "main" (hello@, confirmations and
// reminders) and "nurture" (the personal mailbox follow-ups come from).
// Settings saved here live in the smtp_settings table and win over the SMTP_*
// environment variables (Vercel); resetting deletes the saved row so the
// environment variables apply again.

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

const account = z.enum(["main", "nurture"]);
const passwordHint = (password: string | undefined) => (password ? `••••••••${password.slice(-4)}` : null);

const MISSING_TABLE = "Saving needs the smtp_settings table. Run supabase/migrations/20261028120000_smtp_settings.sql in the Supabase SQL editor first.";

// Everything except the passwords, which only come back from revealSmtpPassword.
export const getSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);
    clearSmtpConfigCache();
    const env = process.env;
    const [main, nurture] = await Promise.all([getSmtpConfig("main"), getSmtpConfig("nurture")]);
    return {
      // Shows what's set even when incomplete, so a missing piece is visible.
      main: {
        source: main?.source ?? "vercel",
        host: main?.host ?? env.SMTP_HOST ?? null,
        port: main ? String(main.port) : env.SMTP_PORT ?? null,
        user: main?.user ?? env.SMTP_USER ?? null,
        from: main?.from ?? env.SMTP_FROM ?? null,
        passwordHint: passwordHint(main?.source === "dashboard" ? main.password : env.SMTP_PASSWORD),
        configured: !!main,
        vercelConfigured: !!getSmtpConfigFromEnv(),
      },
      // null host/user means follow-ups go out through the main mailbox.
      nurture: {
        source: nurture?.source ?? "vercel",
        host: nurture?.host ?? null,
        port: nurture ? String(nurture.port) : null,
        user: nurture?.user ?? env.SMTP_NURTURE_USER ?? null,
        passwordHint: passwordHint(nurture?.source === "dashboard" ? nurture.password : env.SMTP_NURTURE_PASSWORD),
        configured: !!nurture,
        vercelConfigured: !!(env.SMTP_NURTURE_USER && env.SMTP_NURTURE_PASSWORD),
      },
    };
  });

export const saveSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    accessToken: z.string().min(1),
    account,
    host: z.string().trim().min(3).max(253).regex(/^[A-Za-z0-9.-]+$/, "The server should look like email-smtp.eu-north-1.amazonaws.com"),
    port: z.coerce.number().int().min(1).max(65535),
    user: z.string().trim().min(1).max(254),
    password: z.string().max(512).optional(), // blank keeps the current password
    from: z.string().trim().max(320).optional(), // main only
  }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    if (data.account === "main" && !/[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}/.test(data.from ?? "")) {
      throw new Error("Sends as needs an email address, like hello@everconvo.com or Convo <hello@everconvo.com>");
    }
    if (data.account === "nurture" && !data.user.includes("@")) {
      throw new Error("The follow-up mailbox username should be its email address, like timilehin@everconvo.com");
    }
    clearSmtpConfigCache();
    const current = await getSmtpConfig(data.account);
    const password = data.password?.trim() ? data.password.trim() : current?.password;
    if (!password) throw new Error("Enter the password.");
    const { error } = await supabaseAdmin.from("smtp_settings" as any).upsert({
      account: data.account,
      host: data.host,
      port: data.port,
      username: data.user,
      password,
      from_address: data.account === "main" ? data.from : null,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    } as any);
    if (error) throw new Error(/smtp_settings/.test(error.message) ? MISSING_TABLE : error.message);
    clearSmtpConfigCache();
    console.warn(`[audit] admin ${userId} saved ${data.account} SMTP settings (${data.user}@${data.host}:${data.port})`);
    return { ok: true };
  });

// Deletes a mailbox's saved settings so its SMTP_* environment variables apply again.
export const resetSmtpSettings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), account }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const { error } = await supabaseAdmin.from("smtp_settings" as any).delete().eq("account", data.account);
    if (error) throw new Error(error.message);
    clearSmtpConfigCache();
    console.warn(`[audit] admin ${userId} reset ${data.account} SMTP settings to the environment variables`);
    return { ok: true };
  });

export const revealSmtpPassword = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), account }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    console.warn(`[audit] admin ${userId} revealed the ${data.account} SMTP password`);
    clearSmtpConfigCache();
    const fallback = data.account === "nurture" ? process.env.SMTP_NURTURE_PASSWORD : process.env.SMTP_PASSWORD;
    const password = (await getSmtpConfig(data.account as SmtpAccount))?.password ?? fallback;
    if (!password) throw new Error("No password is set.");
    return { password };
  });

// Sends one email through the chosen mailbox to the calling admin, and returns
// the server's error message when it fails.
export const sendSmtpTestEmail = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), account: account.default("main") }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const { data: res } = await supabaseAdmin.auth.admin.getUserById(userId);
    const to = res.user?.email;
    if (!to) throw new Error("Your account has no email address.");
    clearSmtpConfigCache();
    const config = await getSmtpConfig(data.account);
    const result = await sendSmtpMail({
      to,
      subject: data.account === "nurture" ? "Convo follow-up mailbox test" : "Convo SMTP test",
      html: `<p>This test email was sent through <b>${config?.host ?? "your SMTP server"}</b> at ${new Date().toUTCString()}.</p><p>If you can read this, Convo's email settings work.</p>`,
      ...(data.account === "nurture" ? { account: "nurture" as const, fromName: "Convo" } : {}),
      log: { category: "smtp_test", userId },
    });
    return { ...result, to };
  });
