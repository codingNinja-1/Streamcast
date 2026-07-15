export type EmailTemplate = { subject: string; body: string };

// Used if a row is missing from the email_templates table (shouldn't normally happen
// once the seed migration has run, but keeps the dispatcher resilient).
export const DEFAULT_TEMPLATES: Record<string, EmailTemplate> = {
  confirmation: {
    subject: `You're registered for "{{webinar_title}}"`,
    body: `You're confirmed for {{webinar_title}}.\n\nWhen: {{when}} ({{duration_min}} minutes)\n\nWe'll send you reminders 24 hours and 1 hour before it starts.`,
  },
  reminder_24h: {
    subject: `Tomorrow: "{{webinar_title}}"`,
    body: `Just a reminder — {{webinar_title}} starts in about 24 hours on {{when}}.\n\nSave the link below so you can jump in quickly.`,
  },
  reminder_1h: {
    subject: `Starting in 1 hour: "{{webinar_title}}"`,
    body: `{{webinar_title}} starts in 1 hour.\n\nGet ready — your join link is below.`,
  },
  live_now: {
    subject: `We're live now: "{{webinar_title}}"`,
    body: `{{webinar_title}} is live right now!\n\nClick below to join.`,
  },
  follow_up: {
    subject: `Thanks for joining "{{webinar_title}}"`,
    body: `Thanks for being part of {{webinar_title}}.\n\nThe replay is ready — watch it any time using the button below.`,
  },
};

export const TEMPLATE_PLACEHOLDERS = ["webinar_title", "when", "duration_min"] as const;

export function applyPlaceholders(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => vars[key] ?? "");
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

export function renderTemplateEmail(opts: {
  template: EmailTemplate;
  toName: string | null;
  vars: Record<string, string>;
  joinUrl: string | null;
  registrationUrl: string | null;
  ctaLabel?: string;
}): { subject: string; html: string } {
  const { template, toName, vars, joinUrl, registrationUrl, ctaLabel } = opts;
  const subject = applyPlaceholders(template.subject, vars);
  const bodyText = applyPlaceholders(template.body, vars);
  const greet = toName ? `Hi ${escapeHtml(toName)},` : "Hi there,";

  const paragraphs = bodyText
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("\n");

  const cta = joinUrl
    ? `<p style="margin:24px 0;"><a href="${joinUrl}" style="background:#6366f1;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">${ctaLabel ?? "Open webinar room"}</a></p>`
    : registrationUrl
      ? `<p style="margin:24px 0;"><a href="${registrationUrl}" style="background:#6366f1;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">View webinar</a></p>`
      : "";

  const html = `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111;">
    <div style="max-width:560px;margin:0 auto;padding:32px 24px;">
      <h1 style="font-size:20px;margin:0 0 16px;">${greet}</h1>
      ${paragraphs}
      ${cta}
      <p style="color:#666;font-size:12px;margin-top:32px;">Reply to this email if you have any questions.</p>
    </div>
  </body></html>`;

  return { subject, html };
}
