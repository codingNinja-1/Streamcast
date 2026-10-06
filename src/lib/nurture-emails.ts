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
  whatsapp_template_id: string | null;
  whatsapp_vars: string;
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

// Termii template data: the placeholders listed in whatsapp_vars fill the
// template's {{1}}, {{2}}, … in order.
export function whatsappTemplateData(t: Pick<NurtureTemplate, "whatsapp_vars">, vars: Record<string, string>) {
  const keys = t.whatsapp_vars.split(",").map((k) => k.trim().replace(/^\{\{\s*|\s*\}\}$/g, "")).filter(Boolean);
  return Object.fromEntries(keys.map((k, i) => [String(i + 1), vars[k] ?? ""]));
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => vars[k] ?? m);

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}
const inline = (s: string) =>
  escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, '<a href="$2" style="color:#0072E8;">$1</a>');

// Blank lines separate paragraphs; a run of lines starting with "- " is a list.
function chunkHtml(chunk: string) {
  const p = "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2937;";
  const lines = chunk.split("\n");
  if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
    const items = lines.map((l) => `<li style="margin:0 0 8px;">${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("");
    return `<ul style="margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.6;color:#1F2937;">${items}</ul>`;
  }
  return `<p style="${p}">${lines.map(inline).join("<br>")}</p>`;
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

// Deliberately plain: white page, no card or coloured frame, one logo and one
// button. Heavily designed layouts are what Gmail files under Promotions.
export function renderNurtureEmail(t: NurtureTemplate, opts: { vars: Record<string, string>; origin: string; unsubscribeUrl: string }) {
  const subject = fill(t.subject, opts.vars);
  const preheader = fill(t.preheader, opts.vars);
  const ctaUrl = `${opts.origin}${CTA_TARGETS[t.cta_target]?.path ?? CTA_TARGETS.billing.path}`;
  const greet = opts.vars.first_name && opts.vars.first_name !== "there" ? `Hi ${escapeHtml(opts.vars.first_name)},` : "Hi there,";
  const p = "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2937;";
  const body = bodyHtml(fill(t.body, opts.vars));

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:28px 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 0 24px;"><img src="${opts.origin}/logo-email.png" alt="Convo" height="28" style="height:28px;border:0;display:block;"></td></tr>
      <tr><td>
        <p style="${p}">${greet}</p>
        ${body.main}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:#0072E8;">
          <a href="${ctaUrl}" style="display:inline-block;padding:12px 22px;font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escapeHtml(fill(t.cta_label, opts.vars))}</a>
        </td></tr></table>
        <p style="${p}">${NURTURE_SENDER.name}<br><span style="color:#6B7280;">Convo</span></p>
        ${body.ps}
      </td></tr>
      <tr><td style="padding:16px 0 0;border-top:1px solid #E5E7EB;font-size:12px;line-height:1.6;color:#9CA3AF;">
        You're getting this because you created a Convo account. Just reply to reach us.
        <a href="${opts.unsubscribeUrl}" style="color:#9CA3AF;text-decoration:underline;">Unsubscribe</a>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, html };
}
