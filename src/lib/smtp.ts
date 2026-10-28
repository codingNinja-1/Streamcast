import nodemailer, { type Transporter } from "nodemailer";
import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// One pooled transporter per mailbox (hello@ and the personal follow-up mailbox).
const _transporters = new Map<string, Transporter>();

function getSmtpTransporter(opts: { host: string; port: number; user: string; password: string }): Transporter {
  // The password is part of the key so a changed password gets a new connection pool.
  const key = `${opts.host}:${opts.port}:${opts.user}:${createHash("sha256").update(opts.password).digest("hex")}`;
  const existing = _transporters.get(key);
  if (existing) return existing;
  const transporter = nodemailer.createTransport({
    host: opts.host,
    port: opts.port,
    secure: opts.port === 465,
    auth: { user: opts.user, pass: opts.password },
    // Pool connections so the dispatcher can send a batch in parallel without
    // opening one SMTP connection per message (Hostinger limits concurrency).
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });
  _transporters.set(key, transporter);
  return transporter;
}

export function getSmtpConfigFromEnv() {
  const host = process.env.SMTP_HOST;
  const port = process.env.SMTP_PORT;
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASSWORD;
  const from = process.env.SMTP_FROM;
  if (!host || !port || !user || !password || !from) return null;
  return { host, port: Number(port), user, password, from };
}

export type SmtpAccount = "main" | "nurture";
export type SmtpConfig = { host: string; port: number; user: string; password: string; from: string; source: "dashboard" | "vercel" };
type SmtpRow = { account: SmtpAccount; host: string; port: number; username: string; password: string; from_address: string | null };

// Settings saved on the Admin page win over the environment variables. Cached
// briefly so a batch of sends doesn't read the table once per email.
let _cached: { at: number; rows: SmtpRow[] } | null = null;
const CACHE_MS = 30_000;

export function clearSmtpConfigCache() {
  _cached = null;
}

async function savedRows(): Promise<SmtpRow[]> {
  if (_cached && Date.now() - _cached.at < CACHE_MS) return _cached.rows;
  const { data, error } = await supabaseAdmin.from("smtp_settings" as any).select("account,host,port,username,password,from_address");
  // An error means the table isn't there yet (migration not applied): use the env.
  const rows = error ? [] : ((data ?? []) as unknown as SmtpRow[]);
  _cached = { at: Date.now(), rows };
  return rows;
}

// Follow-up (sales) emails go out from a person's own mailbox, kept apart from
// hello@, which sends sign-up confirmations and webinar reminders. The
// follow-up mailbox can live on a different server (SMTP_NURTURE_HOST/PORT);
// without its own login, follow-ups go out through hello@.
function nurtureFromEnv(main: ReturnType<typeof getSmtpConfigFromEnv>) {
  const user = process.env.SMTP_NURTURE_USER;
  const password = process.env.SMTP_NURTURE_PASSWORD;
  if (!user || !password) return null;
  const host = process.env.SMTP_NURTURE_HOST || main?.host;
  const port = Number(process.env.SMTP_NURTURE_PORT || main?.port);
  if (!host || !port) return null;
  return { host, port, user, password, from: user };
}

// The mailbox's own login, or null. For "nurture", null means follow-ups fall
// back to the main mailbox.
export async function getSmtpConfig(account: SmtpAccount = "main"): Promise<SmtpConfig | null> {
  const row = (await savedRows()).find((r) => r.account === account);
  if (row) {
    return { host: row.host, port: row.port, user: row.username, password: row.password, from: row.from_address || row.username, source: "dashboard" };
  }
  const env = account === "main" ? getSmtpConfigFromEnv() : nurtureFromEnv(getSmtpConfigFromEnv());
  return env && { ...env, source: "vercel" };
}

export async function getNurtureSmtpConfig(fromName: string): Promise<SmtpConfig | null> {
  const nurture = await getSmtpConfig("nurture");
  if (nurture) return { ...nurture, from: `${fromName} <${nurture.user}>` };
  return getSmtpConfig("main");
}

// Plain-text alternative for an HTML email. HTML-only messages are a common
// spam signal, so every message carries both parts.
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const text = label.replace(/<[^>]+>/g, "").trim();
      return text && text !== href ? `${text}: ${href}` : href;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type MailCategory =
  | "registration_alert" // to a host: someone registered
  | "follow_up" // to a host: nurture sequence
  | "pro_billing" // to a host: Pro renewal reminders and receipts
  | "viewer_boost" // to a host: viewer boost reminders
  | "admin_alert" // to admins
  | "bill" // Convo Bill
  | "smtp_test"
  | "other";

// Records one send in mail_log for the Admin page. Best-effort: a missing table
// (migration not applied) or a write error never affects the email itself.
type ResendPayload = { html: string; account?: "nurture"; fromName?: string; headers?: Record<string, string> };

async function logMail(entry: { category: MailCategory; to: string; subject: string; ok: boolean; error?: string; userId?: string | null; mailbox: string; messageId?: string; resend?: ResendPayload }) {
  try {
    const row = {
      category: entry.category,
      to_email: entry.to,
      subject: entry.subject.slice(0, 300),
      ok: entry.ok,
      error: entry.error?.slice(0, 500) ?? null,
      user_id: entry.userId ?? null,
      mailbox: entry.mailbox,
    };
    // A failed email keeps its content so an admin can retry it.
    const { error } = await supabaseAdmin.from("mail_log" as any).insert({
      ...row,
      provider_message_id: entry.messageId ?? null,
      resend: entry.ok ? null : entry.resend ?? null,
    });
    // Before the delivery-tracking migration these columns don't exist yet.
    if (error && /provider_message_id|resend/.test(error.message)) await supabaseAdmin.from("mail_log" as any).insert(row);
  } catch (e) {
    console.warn("[mail_log]", e);
  }
}

// fromName overrides the display name in SMTP_FROM; the address stays the same.
// `account: "nurture"` sends from the personal follow-up mailbox instead.
// Every send is logged in mail_log unless `log` is false (registrant emails,
// which email_jobs already tracks).
export async function sendSmtpMail(opts: {
  to: string;
  subject: string;
  html: string;
  headers?: Record<string, string>;
  fromName?: string;
  account?: "nurture";
  log?: { category: MailCategory; userId?: string | null } | false;
}): Promise<SendResult> {
  const config = opts.account === "nurture" ? await getNurtureSmtpConfig(opts.fromName ?? "Convo") : await getSmtpConfig();
  const result = await deliver(config, opts);
  if (opts.log !== false) {
    await logMail({
      category: opts.log?.category ?? "other",
      userId: opts.log?.userId,
      to: opts.to,
      subject: opts.subject,
      ok: result.ok,
      error: result.error,
      messageId: result.messageId,
      resend: { html: opts.html, account: opts.account, fromName: opts.fromName, headers: opts.headers },
      mailbox: config ? `${config.user.includes("@") ? config.user : config.from} via ${config.host}` : "not configured",
    });
  }
  return result;
}

// messageId is the mail server's ID for the email when it gives one: Amazon SES
// answers "250 Ok <id>", and its delivery and bounce reports carry that ID.
export type SendResult = { ok: boolean; error?: string; messageId?: string };

async function deliver(config: SmtpConfig | null, opts: { to: string; subject: string; html: string; headers?: Record<string, string>; fromName?: string }): Promise<SendResult> {
  if (!config) {
    return { ok: false, error: "Email delivery not configured (missing SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD/SMTP_FROM)" };
  }
  const fromAddress = config.from.match(/<([^>]+)>/)?.[1] ?? config.from;
  try {
    const transporter = getSmtpTransporter(config);
    const info = await transporter.sendMail({
      from: opts.fromName ? { name: opts.fromName, address: fromAddress } : config.from,
      // Mailbox logins (Hostinger) are addresses people can reply to; API-style
      // logins (Amazon SES's AKIA… keys) aren't, so replies go to the sender.
      replyTo: config.user.includes("@") ? config.user : fromAddress,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: htmlToText(opts.html),
      headers: opts.headers,
    });
    const messageId = /^250 Ok (\S+)/i.exec(String(info.response ?? ""))?.[1];
    return { ok: true, messageId };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "send failed" };
  }
}
