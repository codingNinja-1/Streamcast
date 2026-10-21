import nodemailer, { type Transporter } from "nodemailer";

// One pooled transporter per mailbox (hello@ and the personal follow-up mailbox).
const _transporters = new Map<string, Transporter>();

function getSmtpTransporter(opts: { host: string; port: number; user: string; password: string }): Transporter {
  const key = `${opts.host}:${opts.port}:${opts.user}`;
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

// Follow-up (sales) emails go out from a person's own mailbox, kept apart from
// hello@, which sends sign-up confirmations and webinar reminders. Falls back
// to hello@ until SMTP_NURTURE_USER and SMTP_NURTURE_PASSWORD are set.
export function getNurtureSmtpConfig(fromName: string) {
  const main = getSmtpConfigFromEnv();
  const user = process.env.SMTP_NURTURE_USER;
  const password = process.env.SMTP_NURTURE_PASSWORD;
  if (!main || !user || !password) return main;
  return { ...main, user, password, from: `${fromName} <${user}>` };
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

// fromName overrides the display name in SMTP_FROM; the address stays the same.
// `account: "nurture"` sends from the personal follow-up mailbox instead.
export async function sendSmtpMail(opts: { to: string; subject: string; html: string; headers?: Record<string, string>; fromName?: string; account?: "nurture" }): Promise<{ ok: boolean; error?: string }> {
  const config = opts.account === "nurture" ? getNurtureSmtpConfig(opts.fromName ?? "Convo") : getSmtpConfigFromEnv();
  if (!config) {
    return { ok: false, error: "Email delivery not configured (missing SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD/SMTP_FROM)" };
  }
  try {
    const transporter = getSmtpTransporter(config);
    await transporter.sendMail({
      from: opts.fromName ? { name: opts.fromName, address: config.from.match(/<([^>]+)>/)?.[1] ?? config.from } : config.from,
      replyTo: config.user,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: htmlToText(opts.html),
      headers: opts.headers,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "send failed" };
  }
}
