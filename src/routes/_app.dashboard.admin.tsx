import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ShieldAlert, Users, Video, Radio, Mail, AlertTriangle, Banknote, TrendingUp, Settings, Gift, Megaphone, Trash2, LifeBuoy, Target, Newspaper, RotateCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useAppConfig } from "@/hooks/use-app-config";
import { StatusBadge } from "@/components/webinar-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { getBillingOverview } from "@/lib/admin-billing.functions";
import { getAdminUsers, getReferralAudit } from "@/lib/admin-users.functions";
import { adminEndWebinarSession, adminDeleteWebinar } from "@/lib/admin-webinars.functions";
import { getAdminOverview } from "@/lib/admin-overview.functions";
import { NurtureSettings } from "@/components/nurture-settings";
import { SmtpSettings } from "@/components/smtp-settings";
import { HostEmailLog } from "@/components/host-email-log";
import { retryAllFailedEmails, retrySelectedEmails } from "@/lib/email-retry.functions";
import { whatsappLink } from "@/lib/phone";
import { toast } from "sonner";
import { PageHeader, StatTile } from "@/components/page-header";
import { getBillOverview, type BillAdminUser } from "@/lib/admin-bill.functions";

function naira(kobo: number) {
  return `₦${(kobo / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "revenue", label: "Revenue" },
  { key: "users", label: "Users" },
  { key: "webinars", label: "Webinars" },
  { key: "emails", label: "Emails" },
  { key: "bill", label: "Bill" },
  { key: "settings", label: "Settings" },
] as const;
type AdminTab = (typeof TABS)[number]["key"];

export const Route = createFileRoute("/_app/dashboard/admin")({
  validateSearch: z.object({ tab: z.enum(TABS.map((t) => t.key) as [AdminTab, ...AdminTab[]]).optional().catch(undefined) }),
  component: AdminPage,
});

type WebinarRow = {
  id: string;
  title: string;
  status: "draft" | "scheduled" | "live" | "ended" | "canceled";
  host_id: string;
  is_automated: boolean | null;
  scheduled_at: string;
  created_at: string;
};

type SubscriptionAdminRow = {
  user_id: string;
  status: "active" | "non_renewing" | "attention" | "cancelled" | "expired";
  current_period_end: string | null;
  created_at: string;
};

// Support (a read-only sub-admin) sees only these tabs; no money or settings.
const SUPPORT_TABS = new Set<AdminTab>(["overview", "users", "webinars", "emails"]);

function AdminPage() {
  const { isAdmin, isSupport, isLoading: checkingAdmin } = useIsAdmin();
  const isStaff = isAdmin || isSupport;
  const requestedTab: AdminTab = Route.useSearch().tab ?? "overview";
  const tab: AdminTab = isAdmin || SUPPORT_TABS.has(requestedTab) ? requestedTab : "overview";
  const appCfg = useAppConfig();
  const qc = useQueryClient();
  const [endingId, setEndingId] = useState<string | null>(null);
  const [emailFilter, setEmailFilter] = useState<"pending" | "sent" | "failed" | null>(null);
  // Failed emails ticked for "Retry selected".
  const [selectedFailed, setSelectedFailed] = useState<Set<string>>(new Set());
  const [userFilter, setUserFilter] = useState<"all" | "pro" | "free">("all");
  const [showIssues, setShowIssues] = useState(false);
  const fetchBilling = useServerFn(getBillingOverview);
  const fetchUsers = useServerFn(getAdminUsers);
  const fetchReferralAudit = useServerFn(getReferralAudit);
  const fetchOverview = useServerFn(getAdminOverview);

  const { data: users } = useQuery({
    queryKey: ["admin-users"],
    enabled: isStaff,
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return fetchUsers({ data: { accessToken } });
    },
    refetchInterval: 60000,
  });

  const { data: referralAudit } = useQuery({
    queryKey: ["admin-referral-audit"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return fetchReferralAudit({ data: { accessToken } });
    },
    refetchInterval: 60000,
  });

  const { data: billing, error: billingError } = useQuery({
    queryKey: ["admin-billing"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return fetchBilling({ data: { accessToken } });
    },
    refetchInterval: 60000,
  });

  const adminEnd = useServerFn(adminEndWebinarSession);
  const adminDelete = useServerFn(adminDeleteWebinar);
  const retryAllFailed = useServerFn(retryAllFailedEmails);
  const retryAll = useMutation({
    mutationFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      return retryAllFailed({ data: { accessToken: sess.session?.access_token ?? "" } });
    },
    onSuccess: ({ requeued, skipped }) => {
      const skippedNote = skipped ? ` ${skipped} skipped because their session already started.` : "";
      toast.success(`${requeued} email${requeued === 1 ? "" : "s"} queued again. They go out within a minute.${skippedNote}`, { duration: 10_000 });
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const retrySelectedFailed = useServerFn(retrySelectedEmails);
  const retrySelected = useMutation({
    mutationFn: async (ids: string[]) => {
      const { data: sess } = await supabase.auth.getSession();
      return retrySelectedFailed({ data: { accessToken: sess.session?.access_token ?? "", ids } });
    },
    onSuccess: ({ requeued, skipped }) => {
      const skippedNote = skipped ? ` ${skipped} skipped because their session already started.` : "";
      toast.success(`${requeued} email${requeued === 1 ? "" : "s"} queued again. They go out within a minute.${skippedNote}`, { duration: 10_000 });
      setSelectedFailed(new Set());
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const accessToken = async () => (await supabase.auth.getSession()).data.session?.access_token ?? "";

  // Ends every live showing of a webinar (automated or one-off) via the server,
  // since row-level security only lets a host change their own webinar.
  const endOccurrence = useMutation({
    mutationFn: async (webinarId: string) => {
      setEndingId(webinarId);
      await adminEnd({ data: { accessToken: await accessToken(), webinarId } });
    },
    onSuccess: () => {
      toast.success("Session ended.");
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setEndingId(null),
  });

  // Admin only (set_support_role checks too).
  const setSupport = useMutation({
    mutationFn: async ({ userId, on }: { userId: string; on: boolean }) => {
      const { error } = await supabase.rpc("set_support_role" as any, { _user_id: userId, _on: on });
      if (error) throw error;
      return on;
    },
    onSuccess: (on) => {
      toast.success(on ? "Support access given. They'll see it next time they open the dashboard." : "Support access removed.");
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteWebinar = useMutation({
    mutationFn: async (webinarId: string) => {
      setEndingId(webinarId);
      await adminDelete({ data: { accessToken: await accessToken(), webinarId } });
    },
    onSuccess: () => {
      toast.success("Webinar deleted. The host has been notified.");
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setEndingId(null),
  });

  // Served by a server function so Support, who can't read other hosts'
  // data directly, sees the same lists.
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-overview"],
    enabled: isStaff,
    queryFn: async () => fetchOverview({ data: { accessToken: await accessToken() } }),
    refetchInterval: 20000,
  });

  if (checkingAdmin || (isStaff && isLoading)) {
    return <div className="grid min-h-[50vh] place-items-center text-muted-foreground">Loading…</div>;
  }

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-md p-10 text-center">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Not authorized</h1>
        <p className="mt-1 text-sm text-muted-foreground">This page is restricted to admin accounts.</p>
        <Link to="/dashboard" className="mt-4 inline-block text-sm text-primary underline">Back to dashboard</Link>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-md p-10 text-center text-destructive">
        Failed to load admin data: {(error as Error)?.message ?? "unknown error"}
      </div>
    );
  }

  const { profiles, registrations, occurrences, emails } = data;
  const webinars = data.webinars as WebinarRow[];
  const pausedIds = new Set(data.pausedIds);
  const subscriptions = data.subscriptions as SubscriptionAdminRow[];
  const nameByHost = new Map(profiles.map((p) => [p.id, p.display_name]));
  const regCountByWebinar = new Map<string, number>();
  for (const r of registrations) regCountByWebinar.set(r.webinar_id, (regCountByWebinar.get(r.webinar_id) ?? 0) + 1);

  const nextOccByWebinar = new Map<string, { id: string; starts_at: string; status: string }>();
  for (const occ of occurrences) {
    const existing = nextOccByWebinar.get(occ.webinar_id);
    // A live session wins; otherwise the earliest upcoming one (rows aren't guaranteed to arrive in order).
    if (!existing || (existing.status !== "live" && (occ.status === "live" || occ.starts_at < existing.starts_at))) {
      nextOccByWebinar.set(occ.webinar_id, occ);
    }
  }

  // Count live occurrences (automated) + non-automated webinars with status="live"
  const liveNowCount =
    occurrences.filter((o) => o.status === "live").length +
    webinars.filter((w) => !w.is_automated && w.status === "live").length;
  const stalled = occurrences.filter(
    (o) => o.status === "scheduled" && Date.now() - new Date(o.starts_at).getTime() > 2 * 60 * 1000
  );

  const filteredEmails = emailFilter ? emails[emailFilter].rows : [];
  const webinarTitleById = new Map(webinars.map((w) => [w.id, w.title]));
  const failedIds = emails.failed.rows.map((j) => j.id);
  const selectedIds = failedIds.filter((id) => selectedFailed.has(id));
  const allFailedSelected = failedIds.length > 0 && selectedIds.length === failedIds.length;
  const toggleFailed = (id: string) =>
    setSelectedFailed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  // ── Launch funnel (activation) ──
  const activeSubs = (subscriptions ?? []).filter((s) => s.status === "active" || s.status === "non_renewing");
  const hostsWithWebinar = new Set(webinars.map((w) => w.host_id)).size;
  const webinarHost = new Map(webinars.map((w) => [w.id, w.host_id]));
  const hostsWithReg = new Set(
    registrations.map((r) => webinarHost.get(r.webinar_id)).filter(Boolean),
  ).size;
  const funnel = [
    { label: "Signed up", value: profiles.length },
    { label: "Created a webinar", value: hostsWithWebinar },
    { label: "Captured a registrant", value: hostsWithReg },
    { label: "Converted to Pro", value: activeSubs.length },
  ];

  // ── Weekly trends (last 8 weeks, oldest → newest) ──
  const WEEKS = 8;
  const WEEK_MS = 7 * 24 * 3600 * 1000;
  const nowMs = Date.now();
  const weeklyBuckets = (items: { t: number; v: number }[]) => {
    const buckets = Array.from({ length: WEEKS }, () => 0);
    for (const it of items) {
      const idx = WEEKS - 1 - Math.floor((nowMs - it.t) / WEEK_MS);
      if (idx >= 0 && idx < WEEKS) buckets[idx] += it.v;
    }
    return buckets;
  };
  const signupWeeks = weeklyBuckets(
    profiles
      .filter((p) => (p as any).created_at)
      .map((p) => ({ t: new Date((p as any).created_at).getTime(), v: 1 })),
  );
  const revenueWeeks = weeklyBuckets(
    (billing?.series ?? []).map((s) => ({ t: new Date(s.paidAt).getTime(), v: s.amountKobo })),
  );

  return (
    <div className="w-full p-6 md:p-8">
      <PageHeader eyebrow="PLATFORM" title="Admin" subtitle={isAdmin ? "Platform-wide view across all hosts." : "Support view: users, webinars and email delivery across all hosts."} />

      <nav className="-mx-6 mb-8 overflow-x-auto border-b border-border px-6 md:mx-0 md:px-0" aria-label="Admin sections">
        <div className="flex min-w-max gap-1">
          {TABS.filter((t) => isAdmin || SUPPORT_TABS.has(t.key)).map((t) => (
            <Link
              key={t.key}
              to="/dashboard/admin"
              search={{ tab: t.key }}
              className={`-mb-px border-b-2 px-3 py-2.5 text-sm transition-colors ${tab === t.key ? "border-primary font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
            </Link>
          ))}
          {isAdmin && (
            <Link to="/dashboard/blog" className="-mb-px flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-sm text-muted-foreground hover:text-foreground">
              <Newspaper className="h-3.5 w-3.5" /> Blog
            </Link>
          )}
        </div>
      </nav>

      {tab === "overview" && (
        <>
        {/* Stats */}
        <div className="mb-6 grid gap-3 grid-cols-2 md:grid-cols-4">
          <StatCard icon={<Video className="h-3.5 w-3.5" />} label="Webinars" value={webinars.length} />
          <StatCard icon={<Users className="h-3.5 w-3.5" />} label="Hosts" value={profiles.length} />
          <StatCard icon={<Users className="h-3.5 w-3.5" />} label="Registrations" value={registrations.length} />
          <StatCard icon={<Radio className="h-3.5 w-3.5" />} label="Live right now" value={liveNowCount} highlight={liveNowCount > 0} />
        </div>

        {/* Launch funnel + trends */}
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><TrendingUp className="h-4 w-4" /> Launch metrics</h2>
        <div className="mb-8 grid gap-4 md:grid-cols-2">
          {/* Activation funnel */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-4 text-xs font-medium uppercase tracking-wide text-muted-foreground">Activation funnel</div>
            <div className="space-y-3">
              {funnel.map((stage, i) => {
                const pctOfTop = funnel[0].value > 0 ? (stage.value / funnel[0].value) * 100 : 0;
                const prev = i > 0 ? funnel[i - 1].value : null;
                const conv = prev && prev > 0 ? Math.round((stage.value / prev) * 100) : null;
                return (
                  <div key={stage.label}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span>{stage.label}</span>
                      <span className="tabular-nums">
                        <span className="font-semibold">{stage.value}</span>
                        {conv != null && <span className="ml-2 text-xs text-muted-foreground">{conv}%</span>}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-gradient-primary" style={{ width: `${Math.max(pctOfTop, stage.value > 0 ? 4 : 0)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Weekly trends */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <WeeklyBars title="New signups · last 8 weeks" values={signupWeeks} format={(v) => String(v)} />
            {isAdmin && (
              <div className="mt-5 border-t border-border pt-4">
                <WeeklyBars title="Revenue · last 8 weeks" values={revenueWeeks} format={(v) => (v ? naira(v) : "₦0")} />
              </div>
            )}
          </div>
        </div>

        {/* Health warnings */}
        {stalled.length > 0 && (
          <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-500">
              <AlertTriangle className="h-4 w-4" /> {stalled.length} occurrence{stalled.length > 1 ? "s" : ""} overdue to start
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Scheduled to go live more than 2 minutes ago but still pending — check that the scheduler is running.
            </p>
          </div>
        )}
        {emails.failed.count > 0 && (
          <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertTriangle className="h-4 w-4" /> {emails.failed.count} email{emails.failed.count > 1 ? "s" : ""} failed to send
            </div>
          </div>
        )}
        </>
      )}

      {tab === "revenue" && (
        <>
        {/* Revenue */}
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Banknote className="h-4 w-4" /> Revenue</h2>
        <div className="mb-6 grid gap-3 grid-cols-2 md:grid-cols-4">
          <StatCard
            label="Total collected"
            value={billing ? naira(billing.totalVolumeKobo) : "—"}
          />
          <StatCard
            label="MRR"
            value={`₦${(((subscriptions ?? []).filter((s) => s.status === "active").length) * appCfg.pro_price_naira).toLocaleString()}`}
          />
          <StatCard
            label="Pro subscribers"
            value={(subscriptions ?? []).filter((s) => s.status === "active" || s.status === "non_renewing").length}
          />
          <StatCard
            label="Payment issues"
            value={(subscriptions ?? []).filter((s) => s.status === "attention").length}
            highlight={(subscriptions ?? []).some((s) => s.status === "attention")}
            danger
            selected={showIssues}
            onClick={() => setShowIssues((v) => !v)}
          />
        </div>

        {showIssues && (() => {
          const issues = (users ?? []).filter((u) => u.subscriptionStatus === "attention");
          return (
            <div className="mb-6 overflow-hidden rounded-xl border border-destructive/30 bg-destructive/5">
              <div className="border-b border-destructive/20 px-4 py-2.5 text-sm font-semibold text-destructive">
                Payment issues ({issues.length})
              </div>
              {issues.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">No payment issues right now. 🎉</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {issues.map((u) => (
                    <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <a href={`mailto:${u.email}`} className="font-medium text-primary hover:underline">{u.email || u.id}</a>
                        <div className="text-xs text-destructive">
                          {u.subscriptionFailureReason
                            ? `Paystack: "${u.subscriptionFailureReason}" — the host needs to update their card.`
                            : "Last subscription payment failed — the host needs to update their card."}
                        </div>
                      </div>
                      <div className="shrink-0 text-xs text-muted-foreground">
                        {u.periodEnd ? `Access until ${new Date(u.periodEnd).toLocaleDateString()}` : "No active period"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className="border-t border-border/50 px-4 py-2 text-[11px] text-muted-foreground">
                Paystack retries failed charges automatically; the host can also fix it from their Billing page. Click an email to reach out.
              </p>
            </div>
          );
        })()}
        {billingError && (
          <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
            Could not load Paystack data: {(billingError as Error).message}
          </div>
        )}
        {billing && billing.transactions.length > 0 && (
          <div className="mb-8 overflow-hidden rounded-2xl border border-border bg-card/70">
            <div className="border-b border-border bg-muted/40 px-3 py-2 text-xs font-medium uppercase text-muted-foreground">
              Recent transactions
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Customer</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Channel</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Reference</th>
                </tr>
              </thead>
              <tbody>
                {billing.transactions.map((t) => (
                  <tr key={t.reference} className="border-b border-border/60 last:border-0">
                    <td className="max-w-[200px] truncate p-3">{t.customerEmail ?? "—"}</td>
                    <td className="p-3 font-medium">{naira(t.amountKobo)}</td>
                    <td className="p-3">
                      <span className={t.status === "success" ? "text-emerald-400" : t.status === "failed" ? "text-destructive" : "text-muted-foreground"}>
                        {t.status}
                      </span>
                    </td>
                    <td className="p-3 text-muted-foreground">{t.channel ?? "—"}</td>
                    <td className="p-3 text-muted-foreground">{t.paidAt ? new Date(t.paidAt).toLocaleString() : "—"}</td>
                    <td className="p-3 font-mono text-xs text-muted-foreground">{t.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}
        </>
      )}

      {tab === "users" && (
        <>
        {/* Users */}
        {(() => {
          const list = users ?? [];
          const proCount = list.filter((u) => u.plan === "pro").length;
          const freeCount = list.length - proCount;
          const shown = userFilter === "all" ? list : list.filter((u) => u.plan === userFilter);
          return (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold"><Users className="h-4 w-4" /> Users</h2>
                <div className="flex gap-1.5 text-xs">
                  {([["all", `All ${list.length}`], ["pro", `Pro ${proCount}`], ["free", `Free ${freeCount}`]] as const).map(([key, label]) => (
                    <button
                      key={key}
                      onClick={() => setUserFilter(key)}
                      className={`rounded-full px-3 py-1 ${userFilter === key ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground hover:text-foreground"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mb-8 overflow-hidden rounded-2xl border border-border bg-card/70">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-sm">
                    <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="p-3">Email</th>
                        <th className="p-3">Name</th>
                        <th className="p-3">WhatsApp</th>
                        <th className="p-3">Plan</th>
                        <th className="p-3">Webinars</th>
                        <th className="p-3">Joined</th>
                        {isAdmin && <th className="p-3"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {shown.length === 0 ? (
                        <tr><td colSpan={isAdmin ? 7 : 6} className="p-4 text-center text-muted-foreground">{users ? "No users." : "Loading…"}</td></tr>
                      ) : shown.map((u) => (
                        <tr key={u.id} className="border-b border-border/50 last:border-0">
                          <td className="p-3">
                            <a href={`mailto:${u.email}`} className="text-primary hover:underline">{u.email || "—"}</a>
                            {u.isAdmin && <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">ADMIN</span>}
                            {u.isSupport && !u.isAdmin && <span className="ml-2 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-500">SUPPORT</span>}
                          </td>
                          <td className="p-3 text-muted-foreground">{u.displayName || "—"}</td>
                          <td className="whitespace-nowrap p-3">
                            {u.whatsapp
                              ? <a href={whatsappLink(u.whatsapp)} target="_blank" rel="noreferrer" className="text-primary hover:underline">{u.whatsapp}</a>
                              : <span className="text-muted-foreground">—</span>}
                          </td>
                          <td className="p-3">
                            {u.plan === "pro" ? (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-500">Pro</span>
                            ) : (
                              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Free</span>
                            )}
                            {u.subscriptionStatus && u.subscriptionStatus !== "active" && (
                              <span className="ml-1 text-[10px] text-muted-foreground">({u.subscriptionStatus})</span>
                            )}
                          </td>
                          <td className="p-3 text-muted-foreground">{u.webinarCount}</td>
                          <td className="p-3 text-muted-foreground">{new Date(u.createdAt).toLocaleDateString()}</td>
                          {isAdmin && (
                            <td className="whitespace-nowrap p-3 text-right">
                              {!u.isAdmin && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-xs"
                                  disabled={setSupport.isPending}
                                  onClick={() => {
                                    const who = u.email || u.displayName || "this user";
                                    const msg = u.isSupport
                                      ? `Remove Support access from ${who}?`
                                      : `Make ${who} Support? They'll see Overview, Users (with emails and WhatsApp numbers), the webinar list and email delivery. They can't open webinars, see revenue or change settings.`;
                                    if (confirm(msg)) setSupport.mutate({ userId: u.id, on: !u.isSupport });
                                  }}
                                >
                                  {u.isSupport ? "Remove Support" : "Make Support"}
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          );
        })()}

        {/* Referral audit */}
        {(referralAudit?.length ?? 0) > 0 && (
          <>
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Gift className="h-4 w-4" /> Referrals</h2>
            <div className="mb-8 space-y-3">
              {referralAudit!.map((r) => (
                <div key={r.referrerId} className="overflow-hidden rounded-2xl border border-border bg-card/70">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium">{r.referrerEmail}</span>
                      {r.referrerIsPro
                        ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-500">PRO</span>
                        : <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">FREE</span>}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {r.totalReferred} referred · {r.qualified} became Pro · {r.rewarded} rewarded
                    </div>
                  </div>
                  <div className="divide-y divide-border/50">
                    {r.referred.map((u, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                        <span className="truncate text-muted-foreground">{u.email}</span>
                        <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                          {u.isPro
                            ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-500">Pro</span>
                            : <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">Free</span>}
                          {u.qualified && <span className="rounded-full bg-primary/15 px-2 py-0.5 font-medium text-primary">Qualified</span>}
                          {u.rewarded && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500">Rewarded</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        </>
      )}

      {tab === "webinars" && (
        <>
        {/* All webinars */}
        <h2 className="mb-3 text-lg font-semibold">All webinars</h2>
        <div className="mb-8 overflow-hidden rounded-2xl border border-border bg-card/70">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">Title</th>
                <th className="p-3">Host</th>
                <th className="p-3">Status</th>
                <th className="p-3">Registrations</th>
                <th className="p-3">Created</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {webinars.map((w) => {
                const nextOcc = w.is_automated ? nextOccByWebinar.get(w.id) : null;
                const displayStatus = nextOcc ? (nextOcc.status === "live" ? "live" : "scheduled") : w.status;
                const displayScheduledAt = nextOcc ? nextOcc.starts_at : w.scheduled_at;
                return (
                  <tr key={w.id} className="border-b border-border/60 last:border-0">
                    <td className="max-w-[240px] truncate p-3 font-medium">
                      {isAdmin ? <Link to="/dashboard/webinars/$id" params={{ id: w.id }} className="hover:underline">{w.title}</Link> : w.title}
                    </td>
                    <td className="p-3 text-muted-foreground">{nameByHost.get(w.host_id) ?? "—"}</td>
                    <td className="p-3">
                      {pausedIds?.has(w.id) && nextOcc?.status !== "live"
                        ? <span className="inline-flex items-center rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-medium text-destructive" title="Paused: the host's Pro ended">Paused · Pro ended</span>
                        : <StatusBadge status={displayStatus} scheduledAt={displayScheduledAt} />}
                    </td>
                    <td className="p-3">{regCountByWebinar.get(w.id) ?? 0}</td>
                    <td className="p-3 text-muted-foreground">{new Date(w.created_at).toLocaleDateString()}</td>
                    <td className="p-3 text-right">
                      {isAdmin && <div className="flex items-center justify-end gap-2">
                        {(nextOcc?.status === "live" || w.status === "live") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={endingId === w.id}
                            onClick={() => {
                              if (confirm(`End the live session for "${w.title}"?`)) endOccurrence.mutate(w.id);
                            }}
                          >
                            {endingId === w.id && endOccurrence.isPending ? "Ending…" : "End session"}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground hover:text-destructive"
                          disabled={endingId === w.id}
                          aria-label={`Delete ${w.title}`}
                          title="Delete webinar"
                          onClick={() => {
                            if (confirm(`Delete "${w.title}" by ${nameByHost.get(w.host_id) ?? "this host"}? This cannot be undone.`)) deleteWebinar.mutate(w.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>}
                    </td>
                  </tr>
                );
              })}
              {webinars.length === 0 && (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No webinars yet.</td></tr>
              )}
            </tbody>
          </table>
          </div>
        </div>
        </>
      )}

      {tab === "emails" && (
        <>
        {/* Email delivery health */}
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Mail className="h-4 w-4" /> Email delivery</h2>
            <p className="text-xs text-muted-foreground">Tap a card to see the emails in that state.</p>
          </div>
          {isAdmin && emails.failed.count > 0 && (
            <div className="flex flex-wrap gap-2">
            {selectedIds.length > 0 && (
              <Button
                size="sm"
                disabled={retrySelected.isPending}
                onClick={() => retrySelected.mutate(selectedIds)}
              >
                <RotateCw className="mr-1 h-3.5 w-3.5" /> {retrySelected.isPending ? "Retrying…" : `Retry ${selectedIds.length} selected`}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={retryAll.isPending}
              onClick={() => { if (confirm(`Queue all ${emails.failed.count} failed emails to send again? Emails about a session that has already started are skipped.`)) retryAll.mutate(); }}
            >
              <RotateCw className="mr-1 h-3.5 w-3.5" /> {retryAll.isPending ? "Retrying…" : `Retry all ${emails.failed.count} failed`}
            </Button>
            </div>
          )}
        </div>
        <div className="mb-6 grid gap-3 grid-cols-3">
          <StatCard
            label="Pending"
            value={emails.pending.count}
            selected={emailFilter === "pending"}
            onClick={() => setEmailFilter(emailFilter === "pending" ? null : "pending")}
          />
          <StatCard
            label="Sent"
            value={emails.sent.count}
            selected={emailFilter === "sent"}
            onClick={() => setEmailFilter(emailFilter === "sent" ? null : "sent")}
          />
          <StatCard
            label="Failed"
            value={emails.failed.count}
            highlight={emails.failed.count > 0}
            danger
            selected={emailFilter === "failed"}
            onClick={() => setEmailFilter(emailFilter === "failed" ? null : "failed")}
          />
        </div>
        {emailFilter && (
          <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
            <div className="border-b border-border bg-muted/40 px-3 py-2 text-xs font-medium uppercase text-muted-foreground">
              {emailFilter} emails ({emails[emailFilter].count}{emails[emailFilter].count > filteredEmails.length ? `, latest ${filteredEmails.length} below` : ""})
              {isAdmin && emailFilter === "failed" && filteredEmails.length > 0 && <span className="ml-2 normal-case">· Tick emails to retry only those.</span>}
            </div>
            {filteredEmails.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">No {emailFilter} emails.</div>
            ) : (
            <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  {isAdmin && emailFilter === "failed" && (
                    <th className="w-10 p-3">
                      <input
                        type="checkbox"
                        aria-label="Select all failed emails"
                        checked={allFailedSelected}
                        onChange={() => setSelectedFailed(allFailedSelected ? new Set() : new Set(failedIds))}
                        className="h-4 w-4 accent-primary"
                      />
                    </th>
                  )}
                  <th className="p-3">Kind</th>
                  <th className="p-3">To</th>
                  <th className="p-3">Webinar</th>
                  <th className="p-3">{emailFilter === "sent" ? "Sent at" : "Scheduled for"}</th>
                  <th className="p-3">Attempts</th>
                  {emailFilter === "failed" && <th className="p-3">Error</th>}
                </tr>
              </thead>
              <tbody>
                {filteredEmails.map((j) => (
                  <tr key={j.id} className={`border-b border-border/60 last:border-0 ${selectedFailed.has(j.id) && emailFilter === "failed" ? "bg-primary/5" : ""}`}>
                    {isAdmin && emailFilter === "failed" && (
                      <td className="p-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${j.to_email}`}
                          checked={selectedFailed.has(j.id)}
                          onChange={() => toggleFailed(j.id)}
                          className="h-4 w-4 accent-primary"
                        />
                      </td>
                    )}
                    <td className="p-3">{j.kind}</td>
                    <td className="p-3 text-muted-foreground">{j.to_email}</td>
                    <td className="max-w-[220px] truncate p-3 text-muted-foreground" title={j.webinar_id ? webinarTitleById.get(j.webinar_id) : undefined}>
                      {(j.webinar_id && webinarTitleById.get(j.webinar_id)) || "—"}
                    </td>
                    <td className="p-3 text-muted-foreground">
                      {new Date(emailFilter === "sent" ? j.sent_at! : j.send_at).toLocaleString()}
                    </td>
                    <td className="p-3">{j.attempts}</td>
                    {emailFilter === "failed" && (
                      <td className="max-w-[320px] truncate p-3 text-destructive" title={j.error ?? ""}>{j.error}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            )}
          </div>
        )}

        {isAdmin && (
          <>
            <div className="mt-8"><HostEmailLog /></div>
            <SmtpSettings />
            <NurtureSettings />
          </>
        )}
        </>
      )}

      {tab === "bill" && <BillAdmin />}

      {tab === "settings" && (
        <>
        {/* Pricing + referral program settings */}
        <AdminSettings />
        </>
      )}

    </div>
  );
}

// Admin-editable contact channels for the dashboard's Contact us page.
// Leaving a field empty hides that channel.
function ContactLinksSettings() {
  const qc = useQueryClient();
  const cfg = useAppConfig();
  const [form, setForm] = useState({ whatsapp: "", instagram: "", tiktok: "", x: "", email: "" });
  useEffect(() => {
    setForm({ whatsapp: cfg.contact_whatsapp, instagram: cfg.contact_instagram, tiktok: cfg.contact_tiktok, x: cfg.contact_x, email: cfg.contact_email });
  }, [cfg.contact_whatsapp, cfg.contact_instagram, cfg.contact_tiktok, cfg.contact_x, cfg.contact_email]);
  const dirty = form.whatsapp !== cfg.contact_whatsapp || form.instagram !== cfg.contact_instagram || form.tiktok !== cfg.contact_tiktok || form.x !== cfg.contact_x || form.email !== cfg.contact_email;

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("update_contact_links" as any, {
        _whatsapp: form.whatsapp, _instagram: form.instagram, _tiktok: form.tiktok, _x: form.x, _email: form.email,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Contact links saved"); qc.invalidateQueries({ queryKey: ["app-config"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const field = (key: keyof typeof form, label: string, placeholder: string) => (
    <div>
      <label htmlFor={`contact-${key}`} className="text-xs font-medium text-muted-foreground">{label}</label>
      <Input id={`contact-${key}`} value={form[key]} placeholder={placeholder} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="mt-1.5" />
    </div>
  );

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card md:col-span-2">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><LifeBuoy className="h-4 w-4" /> Contact links</h2>
      <p className="mb-4 text-xs text-muted-foreground">Shown to hosts on the Contact us page. Leave a field empty to hide that channel.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {field("whatsapp", "WhatsApp number", "+234 801 234 5678")}
        {field("instagram", "Instagram handle", "everconvo")}
        {field("tiktok", "TikTok handle", "everconvo")}
        {field("x", "X handle", "everconvo")}
        {field("email", "Support email", "hello@everconvo.com")}
      </div>
      <Button className="mt-4" size="sm" onClick={() => save.mutate()} disabled={save.isPending || !dirty}>
        {save.isPending ? "Saving…" : "Save contact links"}
      </Button>
    </div>
  );
}

// Convo's own ad pixels: PageView on the homepage and login, CompleteRegistration
// on signup, Purchase on a Pro payment. Separate from hosts' per-webinar pixels.
function MarketingPixelSettings() {
  const qc = useQueryClient();
  const cfg = useAppConfig();
  const [meta, setMeta] = useState("");
  const [tiktok, setTiktok] = useState("");
  useEffect(() => { setMeta(cfg.meta_pixel_id); setTiktok(cfg.tiktok_pixel_id); }, [cfg.meta_pixel_id, cfg.tiktok_pixel_id]);
  const dirty = meta.trim() !== cfg.meta_pixel_id || tiktok.trim().toUpperCase() !== cfg.tiktok_pixel_id;

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("update_marketing_pixels" as any, { _meta_pixel_id: meta.trim(), _tiktok_pixel_id: tiktok.trim() });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Marketing pixels saved"); qc.invalidateQueries({ queryKey: ["app-config"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card md:col-span-2">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Target className="h-4 w-4" /> Marketing pixels</h2>
      <p className="mb-4 text-xs text-muted-foreground">
        Convo's own ad pixels, for your Instagram and TikTok ads. They track homepage visits, signups and Pro purchases. Paste only the ID. Leave empty to turn off.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="mk-meta" className="text-xs font-medium text-muted-foreground">Meta Pixel ID</label>
          <Input id="mk-meta" inputMode="numeric" value={meta} placeholder="e.g. 1234567890123456" onChange={(e) => setMeta(e.target.value)} className="mt-1.5" />
        </div>
        <div>
          <label htmlFor="mk-tiktok" className="text-xs font-medium text-muted-foreground">TikTok Pixel ID</label>
          <Input id="mk-tiktok" value={tiktok} placeholder="e.g. CABC123DEF456GHI789J" onChange={(e) => setTiktok(e.target.value)} className="mt-1.5" />
        </div>
      </div>
      <Button className="mt-4" size="sm" onClick={() => save.mutate()} disabled={save.isPending || !dirty}>
        {save.isPending ? "Saving…" : "Save marketing pixels"}
      </Button>
    </div>
  );
}

function AdminSettings() {
  const qc = useQueryClient();
  const cfg = useAppConfig();
  const [price, setPrice] = useState<number>(cfg.pro_price_naira);
  const [refEnabled, setRefEnabled] = useState<boolean>(cfg.referral_enabled);
  const [threshold, setThreshold] = useState<number>(cfg.referral_threshold);
  const [period, setPeriod] = useState<"week" | "month">(cfg.referral_reward_period);
  const [bannerMsg, setBannerMsg] = useState<string>(cfg.banner_message);
  const [bannerVariant, setBannerVariant] = useState<"info" | "warning" | "success">(cfg.banner_variant);

  // Sync local fields once the real config loads.
  useEffect(() => {
    setPrice(cfg.pro_price_naira);
    setRefEnabled(cfg.referral_enabled);
    setThreshold(cfg.referral_threshold);
    setPeriod(cfg.referral_reward_period);
    setBannerMsg(cfg.banner_message);
    setBannerVariant(cfg.banner_variant);
  }, [cfg.pro_price_naira, cfg.referral_enabled, cfg.referral_threshold, cfg.referral_reward_period, cfg.banner_message, cfg.banner_variant]);

  const save = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => {
      const { error } = await supabase.rpc("update_app_config" as any, patch);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["app-config"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mb-8 grid gap-4 md:grid-cols-2">
      {/* Pricing */}
      <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Settings className="h-4 w-4" /> Pricing</h2>
        <p className="mb-4 text-xs text-muted-foreground">Sets the Pro price shown everywhere and used at checkout.</p>
        <label className="text-xs font-medium text-muted-foreground">Pro plan price (₦ / month)</label>
        <div className="mt-1.5 flex gap-2">
          <Input type="number" min={0} step={500} value={price} onChange={(e) => setPrice(Number(e.target.value) || 0)} className="max-w-[160px]" />
          <Button
            onClick={() => save.mutate({ _pro_price_naira: Math.max(0, Math.round(price)) })}
            disabled={save.isPending || price === cfg.pro_price_naira}
          >
            Save price
          </Button>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-amber-500">
          ⚠️ For subscriptions, also update the amount on your Paystack plan — Paystack's recurring charge is governed by the plan, not this field.
        </p>
      </div>

      {/* Referral program */}
      <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Gift className="h-4 w-4" /> Referral program</h2>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${refEnabled ? "text-emerald-500" : "text-muted-foreground"}`}>{refEnabled ? "Active" : "Off"}</span>
            <Switch checked={refEnabled} onCheckedChange={(v) => { setRefEnabled(v); save.mutate({ _referral_enabled: v }); }} />
          </div>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          When active, a Pro host who refers the set number of signups earns 1 free {period} of Pro (repeats each batch). Referrals are tracked even while off.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Referrals needed</label>
            <Input type="number" min={1} value={threshold} onChange={(e) => setThreshold(Math.max(1, Number(e.target.value) || 1))} className="mt-1.5" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Reward</label>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as "week" | "month")}
              className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="week">1 free week</option>
              <option value="month">1 free month</option>
            </select>
          </div>
        </div>
        <Button
          className="mt-3"
          variant="outline"
          size="sm"
          onClick={() => save.mutate({ _referral_threshold: Math.max(1, Math.round(threshold)), _referral_reward_period: period })}
          disabled={save.isPending || (threshold === cfg.referral_threshold && period === cfg.referral_reward_period)}
        >
          Save referral rules
        </Button>
      </div>

      <ContactLinksSettings />
      <MarketingPixelSettings />

      {/* Broadcast banner */}
      <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card md:col-span-2">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Megaphone className="h-4 w-4" /> Broadcast banner</h2>
          <div className="flex items-center gap-2">
            <span className={`text-xs font-medium ${cfg.banner_enabled ? "text-emerald-500" : "text-muted-foreground"}`}>{cfg.banner_enabled ? "Showing" : "Hidden"}</span>
            <Switch checked={cfg.banner_enabled} onCheckedChange={(v) => save.mutate({ _banner_enabled: v })} />
          </div>
        </div>
        <p className="mb-3 text-xs text-muted-foreground">Shows a message to every logged-in user until they dismiss it. Editing the text re-shows it to everyone.</p>
        <Textarea
          rows={2}
          maxLength={300}
          value={bannerMsg}
          onChange={(e) => setBannerMsg(e.target.value)}
          placeholder="e.g. New: multi-country AI chat is live! Scheduled maintenance Sunday 2-4pm."
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            value={bannerVariant}
            onChange={(e) => setBannerVariant(e.target.value as "info" | "warning" | "success")}
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="info">Info (blue)</option>
            <option value="success">Success (green)</option>
            <option value="warning">Warning (amber)</option>
          </select>
          <Button
            size="sm"
            onClick={() => save.mutate({ _banner_message: bannerMsg.trim(), _banner_variant: bannerVariant })}
            disabled={save.isPending || (bannerMsg.trim() === cfg.banner_message && bannerVariant === cfg.banner_variant)}
          >
            Save message
          </Button>
          {cfg.banner_message && (
            <Button size="sm" variant="ghost" className="text-muted-foreground"
              onClick={() => { setBannerMsg(""); save.mutate({ _banner_message: "", _banner_enabled: false }); }}>
              Clear
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, highlight, danger, selected, onClick }: { icon?: React.ReactNode; label: string; value: number | string; highlight?: boolean; danger?: boolean; selected?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={`rounded-xl border bg-card p-4 text-left shadow-card ${selected ? "border-primary ring-1 ring-primary" : "border-border"} ${onClick ? "cursor-pointer transition-colors hover:border-primary/60" : ""}`}
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon}{label}</div>
      <div className={`mt-1.5 text-2xl font-semibold ${highlight ? (danger ? "text-destructive" : "text-emerald-400") : ""}`}>{value}</div>
    </Tag>
  );
}

function WeeklyBars({ title, values, format }: { title: string; values: number[]; format: (v: number) => string }) {
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const last = values[values.length - 1] ?? 0;
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</span>
        <span className="text-xs text-muted-foreground">this week <span className="font-semibold text-foreground">{format(last)}</span></span>
      </div>
      <div className="flex h-20 items-end gap-1.5">
        {values.map((v, i) => (
          <div
            key={i}
            title={format(v)}
            className={`flex-1 rounded-t ${i === values.length - 1 ? "bg-primary" : "bg-primary/35"}`}
            style={{ height: `${Math.max((v / max) * 100, v > 0 ? 6 : 2)}%` }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground">
        <span>8 wks ago</span>
        <span>total {format(total)}</span>
        <span>now</span>
      </div>
    </div>
  );
}

// Convo Bill (bill.everconvo.com) sign-ups: separate accounts from Convo's
// own users, read through an admin-only server function.
function BillAdmin() {
  const fetchBill = useServerFn(getBillOverview);
  const [filter, setFilter] = useState<"all" | "confirmed" | "unconfirmed">("all");
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-bill"],
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return fetchBill({ data: { accessToken } });
    },
    refetchInterval: 60_000,
  });

  const list = data?.users ?? [];
  const shown = filter === "all" ? list : list.filter((u) => (filter === "confirmed" ? u.confirmed : !u.confirmed));
  const date = (s: string | null) => (s ? new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—");

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Email", "Name", "Business", "Confirmed", "Signed up", "Last sign-in", "Invoices", "Invoiced (NGN)", "Last invoice"];
    const rows = shown.map((u: BillAdminUser) => [u.email, u.name ?? "", u.business ?? "", u.confirmed ? "yes" : "no", u.createdAt, u.lastSignInAt ?? "", u.invoices, u.invoicedTotal, u.lastInvoiceAt ?? ""].map(esc).join(","));
    // BOM first so Excel opens it as UTF-8 (names with accents, ₦).
    const csv = "\ufeff" + [head.map(esc).join(","), ...rows].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `convo-bill-signups-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${shown.length} sign-up${shown.length === 1 ? "" : "s"}.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Convo Bill sign-ups</h2>
          <p className="text-sm text-muted-foreground">
            People who created an account on <a href="https://bill.everconvo.com" target="_blank" rel="noreferrer" className="text-primary hover:underline">bill.everconvo.com</a> to download or share an invoice. Separate from Convo users.
          </p>
        </div>
        <Button variant="outline" onClick={exportCsv} disabled={!shown.length}>Export CSV</Button>
      </div>

      {error && <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{(error as Error).message}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="SIGNED UP" value={data ? data.total.toLocaleString() : "—"} hint={data ? `${data.last24h} today · ${data.last7d} this week` : undefined} />
        <StatTile label="CONFIRMED EMAIL" value={data ? data.confirmed.toLocaleString() : "—"} hint={data && data.total ? `${Math.round((data.confirmed / data.total) * 100)}% of sign-ups` : undefined} tone="good" />
        <StatTile label="INVOICES SAVED" value={data ? data.invoices.toLocaleString() : "—"} hint={data ? `by ${data.usersWithInvoices} ${data.usersWithInvoices === 1 ? "person" : "people"}` : undefined} />
        <StatTile label="NOT CONFIRMED" value={data ? (data.total - data.confirmed).toLocaleString() : "—"} hint="Signed up, never clicked the email link" />
      </div>

      <div>
        <div className="mb-3 flex gap-1.5 text-xs">
          {([["all", `All ${list.length}`], ["confirmed", `Confirmed ${data?.confirmed ?? 0}`], ["unconfirmed", `Not confirmed ${list.length - (data?.confirmed ?? 0)}`]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-full px-3 py-1 ${filter === key ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground hover:text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Email</th>
                  <th className="p-3">Name</th>
                  <th className="p-3">Business</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Invoices</th>
                  <th className="p-3 text-right">Invoiced</th>
                  <th className="p-3">Signed up</th>
                  <th className="p-3">Last active</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">{isLoading ? "Loading…" : "No sign-ups yet."}</td></tr>
                ) : shown.map((u) => (
                  <tr key={u.email} className="border-b border-border/50 last:border-0">
                    <td className="p-3"><a href={`mailto:${u.email}`} className="text-primary hover:underline">{u.email}</a></td>
                    <td className="p-3 text-muted-foreground">{u.name || "—"}</td>
                    <td className="p-3 text-muted-foreground">{u.business || "—"}</td>
                    <td className="p-3">
                      {u.confirmed
                        ? <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-500">Confirmed</span>
                        : <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Not confirmed</span>}
                    </td>
                    <td className="p-3 text-right tabular-nums">{u.invoices}</td>
                    <td className="p-3 text-right tabular-nums text-muted-foreground">{u.invoicedTotal ? naira(u.invoicedTotal * 100) : "—"}</td>
                    <td className="whitespace-nowrap p-3 text-muted-foreground">{date(u.createdAt)}</td>
                    <td className="whitespace-nowrap p-3 text-muted-foreground">{date(u.lastInvoiceAt ?? u.lastSignInAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
