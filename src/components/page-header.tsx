import type { ReactNode } from "react";

// The header every dashboard page opens with: a small mono label, the title,
// one line of context, and the page's main actions on the right.
export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 font-mono text-[11px] font-semibold tracking-[0.2em] text-muted-foreground">{eyebrow}</div>}
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

// A number with a mono label, for the summary row at the top of a page.
export function StatTile({ label, value, hint, tone = "default", icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "default" | "live" | "good"; icon?: ReactNode }) {
  const ring = tone === "live" ? "border-live/40 bg-live/5" : tone === "good" ? "border-emerald-500/30 bg-emerald-500/5" : "border-border bg-card/70";
  return (
    <div className={`rounded-2xl border p-4 md:p-5 ${ring}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-muted-foreground">{label}</span>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </div>
      <div className="mt-2 font-display text-3xl font-bold tabular-nums tracking-tight">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
