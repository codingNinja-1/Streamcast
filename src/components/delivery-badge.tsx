// What happened to an email after the mail server accepted it, from Amazon
// SES's reports (src/routes/api/public/hooks/ses-events.ts). With no report
// yet, it's just "Sent".
const STYLES: Record<string, { label: string; className: string }> = {
  delivered: { label: "Delivered", className: "bg-emerald-500/15 text-emerald-500" },
  bounced: { label: "Bounced", className: "bg-destructive/15 text-destructive" },
  complaint: { label: "Marked spam", className: "bg-orange-500/15 text-orange-500" },
  delayed: { label: "Delayed", className: "bg-amber-500/15 text-amber-500" },
};

export function DeliveryBadge({ status, detail, title }: { status?: string | null; detail?: string | null; title?: string }) {
  const s = status ? STYLES[status] : undefined;
  if (!s) {
    return (
      <span className="whitespace-nowrap rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-500/80" title={title ?? "Accepted by the mail server. No delivery report yet."}>
        Sent
      </span>
    );
  }
  return (
    <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${s.className}`} title={detail ?? undefined}>
      {s.label}
    </span>
  );
}

// Selects with the delivery columns, falling back to the base columns while
// the delivery-tracking migration hasn't been applied.
export const DELIVERY_COLS = ",delivery_status,delivery_detail";
export const missingDeliveryColumns = (message: string | undefined) => !!message && /delivery_status|delivery_detail/.test(message);
