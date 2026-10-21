// Follow-up emails for hosts who signed up but aren't on Pro. The content is
// admin-editable (public.nurture_templates); this file turns a template into
// an email. Shared by the tick job and the Admin page's editor preview.

export type NurtureTemplate = {
  step: number;
  day: number;
  subject: string;
  preheader: string;
  body: string;
  cta_label: string;
  cta_target: CtaTarget;
};

// Who the follow-up emails come from and are signed by. A person's name reads
// as a personal note, which helps them land in Gmail's Primary tab.
export const NURTURE_SENDER = { name: "Timilehin", fromName: "Timilehin from Convo" };

export const CTA_TARGETS = {
  billing: { label: "Billing page (upgrade to Pro)", path: "/dashboard/billing" },
  new_webinar: { label: "Create a webinar", path: "/dashboard/new" },
  guide: { label: "Blog: how to run your first automated webinar", path: "/blog/run-your-first-automated-webinar" },
} as const;
export type CtaTarget = keyof typeof CTA_TARGETS;

export const PLACEHOLDERS: { key: string; help: string }[] = [
  { key: "first_name", help: "Their first name, or \"there\"" },
  { key: "price", help: "Pro monthly price" },
  { key: "annual_price", help: "Pro yearly price" },
  { key: "twelve_months", help: "12 × monthly, to show the yearly saving" },
  { key: "billing_url", help: "Link to the Billing page" },
  { key: "guide_url", help: "Link to the setup guide" },
];

function naira(n: number) {
  return `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export function nurtureVars(opts: { origin: string; priceNaira: number; firstName: string | null }): Record<string, string> {
  return {
    first_name: opts.firstName ?? "there",
    price: naira(opts.priceNaira),
    annual_price: naira(opts.priceNaira * 10),
    twelve_months: naira(opts.priceNaira * 12),
    billing_url: `${opts.origin}${CTA_TARGETS.billing.path}`,
    guide_url: `${opts.origin}${CTA_TARGETS.guide.path}`,
  };
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => vars[k] ?? m);

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}
const inline = (s: string) =>
  escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');

// Close to what Gmail itself sends when you type a message.
const TEXT = "font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222222;";
const P = "margin:0 0 14px;";

// Blank lines separate paragraphs; a run of lines starting with "- " is a list.
function chunkHtml(chunk: string) {
  const lines = chunk.split("\n");
  if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
    const items = lines.map((l) => `<li style="margin:0 0 6px;">${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("");
    return `<ul style="margin:0 0 14px;padding-left:22px;">${items}</ul>`;
  }
  return `<p style="${P}">${lines.map(inline).join("<br>")}</p>`;
}

// Splits the body into the main text and any "P.S." paragraphs, which go
// after the sign-off, the way a personal email would have them.
function bodyHtml(body: string) {
  const chunks = body.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((c) => c.trim()).filter(Boolean);
  const isPs = (c: string) => /^p\.?\s?s\.?\b/i.test(c);
  return {
    main: chunks.filter((c) => !isPs(c)).map(chunkHtml).join("\n"),
    ps: chunks.filter(isPs).map(chunkHtml).join("\n"),
  };
}

// Written to look like a note someone typed, because designed layouts (logos,
// buttons, hidden preview text) are what Gmail files under Promotions.
export function renderNurtureEmail(t: NurtureTemplate, opts: { vars: Record<string, string>; origin: string; unsubscribeUrl: string }) {
  const subject = fill(t.subject, opts.vars);
  const ctaUrl = `${opts.origin}${CTA_TARGETS[t.cta_target]?.path ?? CTA_TARGETS.billing.path}`;
  // Empty link text sends the email with no link at all, only the reply ask.
  const ctaLabel = fill(t.cta_label, opts.vars).trim();
  const greet = opts.vars.first_name && opts.vars.first_name !== "there" ? `Hi ${escapeHtml(opts.vars.first_name)},` : "Hi there,";
  const body = bodyHtml(fill(t.body, opts.vars));

  // No logo, no button, no hidden preview text, no styled footer: the inbox
  // preview is simply the first lines of the note, as in a typed email.
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:16px;">
<div style="${TEXT}">
<p style="${P}">${greet}</p>
${body.main}
${ctaLabel ? `<p style="${P}">${escapeHtml(ctaLabel)}: <a href="${ctaUrl}">${ctaUrl}</a></p>` : ""}
<p style="${P}">${NURTURE_SENDER.name}<br>Convo</p>
${body.ps}
<p style="${P}color:#6B7280;">Don't want these emails? <a href="${opts.unsubscribeUrl}" style="color:#6B7280;">Unsubscribe</a>.</p>
</div>
</body></html>`;
  return { subject, html };
}
