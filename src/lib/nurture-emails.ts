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
    .replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, '<a href="$2" style="color:#0072E8;">$1</a>');

// Blank lines separate paragraphs; a run of lines starting with "- " is a list.
function bodyHtml(body: string) {
  const p = "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2937;";
  return body
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const lines = chunk.split("\n");
      if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
        const items = lines.map((l) => `<li style="margin:0 0 8px;">${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("");
        return `<ul style="margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.6;color:#1F2937;">${items}</ul>`;
      }
      return `<p style="${p}">${lines.map(inline).join("<br>")}</p>`;
    })
    .join("\n");
}

export function renderNurtureEmail(t: NurtureTemplate, opts: { vars: Record<string, string>; origin: string; unsubscribeUrl: string }) {
  const subject = fill(t.subject, opts.vars);
  const preheader = fill(t.preheader, opts.vars);
  const ctaUrl = `${opts.origin}${CTA_TARGETS[t.cta_target]?.path ?? CTA_TARGETS.billing.path}`;
  const greet = opts.vars.first_name && opts.vars.first_name !== "there" ? `Hi ${escapeHtml(opts.vars.first_name)},` : "Hi there,";
  const p = "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2937;";

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#F3F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F9;"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;"><a href="${opts.origin}"><img src="${opts.origin}/logo-email.png" alt="Convo" height="32" style="height:32px;border:0;display:block;"></a></td></tr>
      <tr><td style="background:#FFFFFF;border-radius:14px;padding:32px 28px;">
        <p style="${p}font-weight:600;">${greet}</p>
        ${bodyHtml(fill(t.body, opts.vars))}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:10px;background:#0072E8;">
          <a href="${ctaUrl}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(fill(t.cta_label, opts.vars))} &rarr;</a>
        </td></tr></table>
        <p style="margin:0;font-size:16px;line-height:1.6;color:#1F2937;">The Convo team</p>
      </td></tr>
      <tr><td style="padding:20px 8px 0;font-size:12px;line-height:1.6;color:#6B7280;text-align:center;">
        You're getting this because you created a Convo account. Reply to this email to reach us.<br>
        <a href="${opts.unsubscribeUrl}" style="color:#6B7280;text-decoration:underline;">Unsubscribe from these emails</a>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, html };
}
