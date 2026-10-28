import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { MAX_EMAIL_ATTEMPTS } from "@/lib/email-status";
import { DELIVERY_COLS, DeliveryBadge, missingDeliveryColumns } from "@/components/delivery-badge";

const PAGE_SIZE = 50;
const COLS = "id,kind,to_email,to_name,send_at,sent_at,attempts,error,preview_subject,webinar_id";

type Section = "sent" | "failed" | "retrying" | "scheduled";
type Row = {
  id: string;
  kind: string;
  to_email: string | null;
  to_name: string | null;
  send_at: string;
  sent_at: string | null;
  attempts: number;
  error: string | null;
  preview_subject: string | null;
  webinar_id: string | null;
  delivery_status?: string | null;
  delivery_detail?: string | null;
};

const SECTIONS: { key: Section; label: string; hint: string }[] = [
  { key: "sent", label: "Sent", hint: "Accepted by the mail server" },
  { key: "failed", label: "Failed", hint: "Out of tries" },
  { key: "retrying", label: "Retrying", hint: "Failed once, trying again" },
  { key: "scheduled", label: "Scheduled", hint: "Waiting for their send time" },
];

// Each section is its own query with an exact count, newest first for history
// and soonest first for what's coming, so no email falls outside a fixed-size
// list. Admins see every host's emails; hosts see only their own webinars'.
export function EmailLogSections() {
  const { user } = useAuth();
  const { isAdmin, isLoading: checkingAdmin } = useIsAdmin();
  const [section, setSection] = useState<Section>("sent");
  const [hostId, setHostId] = useState("");
  const [webinarId, setWebinarId] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<{ subject: string | null; html: string } | null>(null);

  // Debounce the recipient search.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(0), [section, hostId, webinarId, query]);

  const { data: lookup } = useQuery({
    queryKey: ["email-log-lookup", user?.id, isAdmin],
    enabled: !!user && !checkingAdmin,
    queryFn: async () => {
      let webinarsQuery = supabase.from("webinars").select("id,title,host_id").order("created_at", { ascending: false });
      if (!isAdmin) webinarsQuery = webinarsQuery.eq("host_id", user!.id);
      const [{ data: webinars }, { data: profiles }] = await Promise.all([
        webinarsQuery,
        isAdmin ? supabase.from("profiles").select("id,display_name") : Promise.resolve({ data: [] as { id: string; display_name: string | null }[] }),
      ]);
      return { webinars: webinars ?? [], hostNames: new Map((profiles ?? []).map((p) => [p.id, p.display_name ?? "Unnamed host"])) };
    },
  });
  const webinars = lookup?.webinars ?? [];
  const webinarById = new Map(webinars.map((w) => [w.id, w]));
  const hosts = isAdmin ? [...new Set(webinars.map((w) => w.host_id))].map((id) => ({ id, name: lookup?.hostNames.get(id) ?? "Unnamed host" })).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const webinarOptions = hostId ? webinars.filter((w) => w.host_id === hostId) : webinars;

  // Webinar ids the log is limited to, or null for every email (admin, no filter).
  const scopeIds: string[] | null = webinarId
    ? [webinarId]
    : hostId || !isAdmin
      ? webinarOptions.map((w) => w.id)
      : null;

  function scoped(select: string, count?: "exact") {
    let q = supabase.from("email_jobs").select(select, count ? { count, head: select === "id" } : undefined);
    if (scopeIds) q = q.in("webinar_id", scopeIds.length ? scopeIds : ["00000000-0000-0000-0000-000000000000"]);
    if (query) q = q.ilike("to_email", `%${query.replace(/[%_]/g, "")}%`);
    return q;
  }
  function inSection(q: ReturnType<typeof scoped>, s: Section) {
    if (s === "sent") return q.not("sent_at", "is", null);
    if (s === "failed") return q.is("sent_at", null).not("error", "is", null).gte("attempts", MAX_EMAIL_ATTEMPTS);
    if (s === "retrying") return q.is("sent_at", null).not("error", "is", null).lt("attempts", MAX_EMAIL_ATTEMPTS);
    return q.is("sent_at", null).is("error", null);
  }

  const ready = !!lookup && !checkingAdmin;
  const scopeKey = [isAdmin, hostId, webinarId, query, scopeIds?.join(",")];

  const { data: counts } = useQuery({
    queryKey: ["email-log-counts", ...scopeKey],
    enabled: ready,
    refetchInterval: 15_000,
    queryFn: async () => {
      const results = await Promise.all(SECTIONS.map((s) => inSection(scoped("id", "exact"), s.key)));
      return Object.fromEntries(SECTIONS.map((s, i) => [s.key, results[i].count ?? 0])) as Record<Section, number>;
    },
  });

  const { data: rows, isLoading, refetch } = useQuery({
    queryKey: ["email-log-rows", section, page, ...scopeKey],
    enabled: ready,
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
    queryFn: async () => {
      const newestFirst = section === "sent" || section === "failed";
      const orderBy = section === "sent" ? "sent_at" : "send_at";
      const load = (cols: string) =>
        inSection(scoped(cols), section)
          .order(orderBy, { ascending: !newestFirst })
          .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      let { data, error } = await load(COLS + DELIVERY_COLS);
      if (missingDeliveryColumns(error?.message)) ({ data, error } = await load(COLS));
      if (error) throw error;
      return (data ?? []) as unknown as Row[];
    },
  });

  async function openPreview(id: string) {
    const { data } = await supabase.from("email_jobs").select("preview_subject,preview_html").eq("id", id).maybeSingle();
    if (data?.preview_html) setPreview({ subject: data.preview_subject, html: data.preview_html });
    else setPreview({ subject: data?.preview_subject ?? null, html: "<p style='font-family:sans-serif;padding:24px;color:#555'>No preview yet. It's saved when the email is sent.</p>" });
  }

  const total = counts?.[section] ?? 0;
  const from = total ? page * PAGE_SIZE + 1 : 0;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  const timeLabel = section === "sent" ? "Sent at" : section === "scheduled" ? "Sends at" : "Was due";

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SECTIONS.map((s) => {
          const active = section === s.key;
          const n = counts?.[s.key];
          const alert = s.key === "failed" && !!n;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              aria-pressed={active}
              className={`rounded-2xl border p-4 text-left transition-colors md:p-5 ${active ? "border-primary bg-primary/10" : alert ? "border-live/40 bg-live/5 hover:bg-live/10" : "border-border bg-card/70 hover:bg-muted/40"}`}
            >
              <span className="font-mono text-[10px] font-semibold tracking-[0.18em] text-muted-foreground">{s.label.toUpperCase()}</span>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums tracking-tight">{n ?? "…"}</div>
              <div className="mt-1 text-xs text-muted-foreground">{s.hint}</div>
            </button>
          );
        })}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by recipient email" aria-label="Search by recipient email" className="pl-9" />
        </div>
        {isAdmin && (
          <select
            aria-label="Filter by host"
            value={hostId}
            onChange={(e) => { setHostId(e.target.value); setWebinarId(""); }}
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All hosts</option>
            {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        )}
        <select
          aria-label="Filter by webinar"
          value={webinarId}
          onChange={(e) => setWebinarId(e.target.value)}
          className="h-10 max-w-[260px] rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All webinars</option>
          {webinarOptions.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
        </select>
        <Button variant="outline" onClick={() => refetch()}>Refresh</Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
        {isLoading || !ready ? (
          <div className="p-10 text-center text-muted-foreground">Loading…</div>
        ) : !rows?.length ? (
          <div className="p-10 text-center text-muted-foreground">No {section} emails{query ? ` matching "${query}"` : ""}.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="p-3">Kind</th>
                  <th className="p-3">To</th>
                  <th className="p-3">Webinar</th>
                  {isAdmin && <th className="p-3">Host</th>}
                  <th className="p-3">{timeLabel}</th>
                  <th className="p-3">{section === "failed" || section === "retrying" ? "Error" : "Subject"}</th>
                  {section === "sent" && <th className="p-3">Delivery</th>}
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => {
                  const w = j.webinar_id ? webinarById.get(j.webinar_id) : undefined;
                  const showError = section === "failed" || section === "retrying";
                  return (
                    <tr key={j.id} className="border-b border-border/60 last:border-0">
                      <td className="p-3"><Badge variant="secondary">{j.kind}</Badge></td>
                      <td className="max-w-[240px] truncate p-3" title={j.to_email ?? undefined}>{j.to_name ? `${j.to_name} <${j.to_email}>` : j.to_email}</td>
                      <td className="max-w-[200px] truncate p-3 text-muted-foreground" title={w?.title}>{w?.title ?? "—"}</td>
                      {isAdmin && <td className="max-w-[160px] truncate p-3 text-muted-foreground">{w ? lookup?.hostNames.get(w.host_id) ?? "Unnamed host" : "—"}</td>}
                      <td className="whitespace-nowrap p-3 text-muted-foreground">{new Date(section === "sent" ? j.sent_at! : j.send_at).toLocaleString()}</td>
                      <td className={`max-w-[300px] truncate p-3 ${showError ? "text-destructive" : ""}`} title={(showError ? j.error : j.preview_subject) ?? undefined}>
                        {(showError ? j.error : j.preview_subject) ?? <span className="text-muted-foreground">—</span>}
                        {section === "retrying" && <span className="ml-1 text-xs text-muted-foreground">(try {j.attempts} of {MAX_EMAIL_ATTEMPTS})</span>}
                      </td>
                      {section === "sent" && <td className="p-3"><DeliveryBadge status={j.delivery_status} detail={j.delivery_detail} /></td>}
                      <td className="p-3 text-right">
                        {section !== "scheduled" && <Button size="sm" variant="ghost" onClick={() => openPreview(j.id)}>Preview</Button>}
                      </td>
                    </tr>
                  );
                })}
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

      {preview && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={() => setPreview(null)}>
          <div className="flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-border p-3">
              <div className="truncate text-sm font-medium">{preview.subject}</div>
              <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Close</Button>
            </div>
            <iframe title="email preview" sandbox="allow-same-origin" className="flex-1 bg-white" srcDoc={preview.html} />
          </div>
        </div>
      )}
    </div>
  );
}
