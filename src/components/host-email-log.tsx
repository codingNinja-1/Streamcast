import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PAGE_SIZE = 50;

// "attempted": rebuilt from history, where the old emailers marked an email
// done before sending it, so success can't be confirmed.
type Status = "all" | "failed" | "sent" | "attempted";
const STATUSES: Status[] = ["all", "failed", "sent", "attempted"];
type Row = { id: string; created_at: string; category: string; to_email: string; user_id: string | null; subject: string | null; ok: boolean; error: string | null; mailbox: string | null };

const CATEGORIES: Record<string, string> = {
  registration_alert: "New registration alert",
  follow_up: "Follow-up email",
  pro_billing: "Pro billing",
  viewer_boost: "Viewer boost",
  admin_alert: "Admin alert",
  bill: "Convo Bill",
  smtp_test: "SMTP test",
  other: "Other",
};

// Admin list of every email sent outside the registrant queue: alerts and
// follow-ups to hosts, billing, admin alerts. Read from mail_log, which the
// server writes on every send (src/lib/smtp.ts).
export function HostEmailLog() {
  const [status, setStatus] = useState<Status>("all");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(0), [status, category, query]);

  function filtered(select: string, s: Status, count?: boolean) {
    let q = supabase.from("mail_log" as any).select(select, count ? { count: "exact", head: true } : undefined);
    if (s === "failed") q = q.eq("ok", false);
    if (s === "sent") q = q.eq("ok", true).neq("mailbox", "history");
    if (s === "attempted") q = q.eq("ok", true).eq("mailbox", "history");
    if (category) q = q.eq("category", category);
    if (query) q = q.ilike("to_email", `%${query.replace(/[%_]/g, "")}%`);
    return q;
  }

  const { data: counts, error: countError } = useQuery({
    queryKey: ["host-mail-log-counts", category, query],
    refetchInterval: 20_000,
    queryFn: async () => {
      const [all, failed, sent, attempted] = await Promise.all(STATUSES.map((s) => filtered("id", s, true)));
      if (all.error) throw all.error;
      return { all: all.count ?? 0, failed: failed.count ?? 0, sent: sent.count ?? 0, attempted: attempted.count ?? 0 };
    },
  });

  const { data: rows, isLoading, error: rowsError } = useQuery({
    queryKey: ["host-mail-log-rows", status, category, query, page],
    placeholderData: keepPreviousData,
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await filtered("id,created_at,category,to_email,user_id,subject,ok,error,mailbox", status)
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });

  const { data: hostNames } = useQuery({
    queryKey: ["host-mail-log-names"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("id,display_name");
      return new Map((data ?? []).map((p) => [p.id, p.display_name ?? "Unnamed host"]));
    },
  });

  // A count-only request on a missing table comes back empty rather than as an
  // error, so the row query is the one that reveals it.
  const missingTable = [countError, rowsError].some((e) => !!e && /mail_log/.test((e as Error).message));
  const total = counts?.[status] ?? 0;
  const from = total ? page * PAGE_SIZE + 1 : 0;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);

  return (
    <div className="mb-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Send className="h-4 w-4" /> Emails to hosts</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        New registration alerts, follow-ups, Pro billing, viewer boost and admin emails. Emails to registrants are in the cards above.
        "Sent" means the mail server accepted it. "Attempted" emails are from before this log existed: Convo tried to send them but didn't record the result, so likely failures are marked Failed.
      </p>

      {missingTable ? (
        <div className="rounded-2xl border border-border bg-card/70 p-6 text-sm text-muted-foreground">
          Run <code>supabase/migrations/20261028150000_mail_log.sql</code> in the Supabase SQL editor to start recording these. Emails sent before that aren't recorded.
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border border-border p-0.5" role="tablist" aria-label="Status">
              {STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={status === s}
                  onClick={() => setStatus(s)}
                  className={`rounded-md px-3 py-1.5 text-sm capitalize ${status === s ? "bg-primary text-primary-foreground" : s === "failed" && counts?.failed ? "text-destructive" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {s} {counts ? `(${counts[s]})` : ""}
                </button>
              ))}
            </div>
            <select
              aria-label="Filter by type"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">All types</option>
              {Object.entries(CATEGORIES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by recipient email" aria-label="Search by recipient email" className="pl-9" />
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
            {isLoading ? (
              <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>
            ) : !rows?.length ? (
              <div className="p-8 text-center text-sm text-muted-foreground">No {status === "all" ? "" : `${status} `}emails yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-sm">
                  <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="p-3">When</th>
                      <th className="p-3">Type</th>
                      <th className="p-3">To</th>
                      <th className="p-3">Subject</th>
                      <th className="p-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-b border-border/60 last:border-0">
                        <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(r.created_at).toLocaleString()}</td>
                        <td className="whitespace-nowrap p-3">{CATEGORIES[r.category] ?? r.category}</td>
                        <td className="max-w-[240px] p-3">
                          <div className="truncate" title={r.to_email}>{r.to_email}</div>
                          {r.user_id && hostNames?.get(r.user_id) && <div className="truncate text-xs text-muted-foreground">{hostNames.get(r.user_id)}</div>}
                        </td>
                        <td className="max-w-[280px] truncate p-3 text-muted-foreground" title={r.subject ?? undefined}>{r.subject ?? "—"}</td>
                        <td className="max-w-[280px] p-3">
                          {r.ok && r.mailbox === "history" ? (
                            <span
                              className="whitespace-nowrap rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground"
                              title="From before this log existed. Convo tried to send it, but back then it didn't record whether the mail server accepted it."
                            >
                              Attempted
                            </span>
                          ) : r.ok ? (
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-500" title={r.mailbox ?? undefined}>Sent</span>
                          ) : (
                            <div className="truncate text-xs text-destructive" title={r.error ?? undefined}>
                              <span className="mr-1.5 rounded-full bg-destructive/15 px-2.5 py-0.5 font-semibold">Failed</span>{r.error}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {total > 0 && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                <span>{from}–{to} of {total}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                  <Button size="sm" variant="ghost" aria-label="Next page" disabled={to >= total} onClick={() => setPage((p) => p + 1)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
