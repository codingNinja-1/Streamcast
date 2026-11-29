import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

// Who watched and for how long, from the reports the room and replay pages
// send (watch_sessions, 20261129120000_watch_time.sql).

type Reg = { id: string; name?: string | null; email?: string | null; phone?: string | null; registered_at?: string | null };
type Watch = { registration_id: string; kind: "live" | "replay"; watch_seconds: number; max_position: number; joined_at: string };
type Person = Reg & { live: number; replay: number; furthest: number; joined: string | null };
type Filter = "all" | "attended" | "absent" | "left" | "replay";

const mins = (s: number) => (s < 60 ? `${s}s` : `${Math.round(s / 60)} min`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function AttendanceSection({ webinarId, registrations, durationMin, offerMin, slug }: {
  webinarId: string;
  registrations: Reg[];
  durationMin: number;
  // When the Pay Now button appears, if set: "left before the offer" uses it.
  offerMin: number | null;
  slug: string;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const { data: rows, error } = useQuery({
    queryKey: ["watch-sessions", webinarId],
    retry: false,
    queryFn: async () => {
      const out: Watch[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("watch_sessions" as any).select("registration_id,kind,watch_seconds,max_position,joined_at").eq("webinar_id", webinarId).order("id").range(from, from + 999);
        if (error) throw error;
        out.push(...((data ?? []) as unknown as Watch[]));
        if (!data || data.length < 1000) return out;
      }
    },
    refetchInterval: 60_000,
  });

  const total = Math.max(60, durationMin * 60);
  const cutoff = offerMin != null ? offerMin * 60 : total / 2;
  const people = useMemo(() => {
    const by = new Map<string, Person>();
    for (const r of registrations) by.set(r.id, { ...r, live: 0, replay: 0, furthest: 0, joined: null });
    for (const w of rows ?? []) {
      const p = by.get(w.registration_id); if (!p) continue;
      if (w.kind === "live") { p.live += w.watch_seconds; p.furthest = Math.max(p.furthest, w.max_position); if (!p.joined || w.joined_at < p.joined) p.joined = w.joined_at; }
      else p.replay += w.watch_seconds;
    }
    return [...by.values()];
  }, [registrations, rows]);

  if (error) {
    return (
      <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
        <Title />
        <p className="text-sm text-muted-foreground">Watch tracking needs a database update that hasn't been run yet.</p>
      </div>
    );
  }

  const attended = people.filter((p) => p.live > 0);
  const replayOnly = people.filter((p) => p.live === 0 && p.replay > 0);
  const stayed = attended.filter((p) => p.furthest >= total * 0.9);
  const avg = attended.length ? Math.round(attended.reduce((a, p) => a + p.live, 0) / attended.length) : 0;
  const rate = registrations.length ? Math.round((attended.length / registrations.length) * 100) : 0;

  // Drop-off: how many attendees reached each minute of the video.
  const steps = Math.min(60, Math.max(1, Math.ceil(total / 60)));
  const bucket = total / steps;
  const curve = Array.from({ length: steps }, (_, i) => attended.filter((p) => p.furthest >= i * bucket).length);
  const peak = Math.max(1, ...curve);

  const shown = people
    .filter((p) => filter === "all" || (filter === "attended" && p.live > 0) || (filter === "absent" && p.live === 0 && p.replay === 0)
      || (filter === "left" && p.live > 0 && p.furthest < cutoff) || (filter === "replay" && p.replay > 0))
    .sort((a, b) => b.live - a.live || b.replay - a.replay);

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Name", "Email", "Phone", "Attended live", "Minutes watched live", "Furthest point (min)", "% of webinar", "Watched replay (min)"];
    const lines = people.map((p) => [p.name, p.email, p.phone, p.live > 0 ? "Yes" : "No", Math.round(p.live / 60), Math.round(p.furthest / 60), Math.min(100, Math.round((p.furthest / total) * 100)), Math.round(p.replay / 60)].map(esc).join(","));
    const url = URL.createObjectURL(new Blob(["﻿" + [head.map(esc).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = `${slug}-attendance.csv`; a.click(); URL.revokeObjectURL(url);
  }

  const chips: [Filter, string, number][] = [
    ["all", "Everyone", people.length],
    ["attended", "Attended", attended.length],
    ["absent", "Didn't show", people.filter((p) => p.live === 0 && p.replay === 0).length],
    ["left", offerMin != null ? "Left before the offer" : "Left before halfway", attended.filter((p) => p.furthest < cutoff).length],
    ["replay", "Watched replay", people.filter((p) => p.replay > 0).length],
  ];

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Title />
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={!people.length}><Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV</Button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Attended live" value={`${attended.length}`} sub={`${rate}% of ${registrations.length} registered`} />
        <Stat label="Average watch time" value={attended.length ? mins(avg) : "—"} sub={`of ${durationMin} min`} />
        <Stat label="Stayed to the end" value={`${stayed.length}`} sub={attended.length ? `${Math.round((stayed.length / attended.length) * 100)}% of attendees` : "—"} />
        <Stat label="Replay only" value={`${replayOnly.length}`} sub="missed live, watched later" />
      </div>

      {attended.length > 0 ? (
        <div className="mt-5">
          <div className="mb-2 text-sm font-medium">Still watching, by point in the webinar</div>
          <div className="relative flex h-28 items-end gap-px" role="img" aria-label={`Drop-off chart: ${curve[0]} attendees at the start, ${curve[curve.length - 1]} near the end`}>
            {curve.map((n, i) => (
              <div key={i} className="group relative flex-1 rounded-t-sm bg-primary/70 hover:bg-primary" style={{ height: `${Math.max(2, (n / peak) * 100)}%` }}>
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background group-hover:block">
                  {clock(i * bucket)} · {n} watching
                </span>
              </div>
            ))}
            {offerMin != null && offerMin * 60 < total && (
              <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-amber-400" style={{ left: `${(offerMin * 60 / total) * 100}%` }} />
            )}
          </div>
          <div className="relative mt-1 flex justify-between text-[10px] text-muted-foreground">
            <span>Start</span>
            {offerMin != null && offerMin * 60 < total && (
              <span className="absolute -translate-x-1/2 text-amber-500" style={{ left: `${(offerMin * 60 / total) * 100}%` }}>Offer · {offerMin} min</span>
            )}
            <span>{durationMin} min</span>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">No one has watched yet. Watch time is recorded for people who join through their personal link from now on.</p>
      )}

      <div className="mt-5 flex flex-wrap gap-1.5">
        {chips.map(([k, label, n]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={`rounded-full border px-2.5 py-1 text-xs ${filter === k ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-accent"}`}>
            {label} <span className="tabular-nums">{n}</span>
          </button>
        ))}
      </div>

      <div className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
            <tr><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Live</th><th className="px-3 py-2 font-medium">Reached</th><th className="px-3 py-2 font-medium">Replay</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.slice(0, 500).map((p) => (
              <tr key={p.id}>
                <td className="max-w-[220px] px-3 py-2"><div className="truncate font-medium">{p.name || "—"}</div><div className="truncate text-xs text-muted-foreground">{p.email}</div></td>
                <td className="px-3 py-2 tabular-nums">{p.live ? mins(p.live) : <span className="text-muted-foreground">Didn't attend</span>}</td>
                <td className="px-3 py-2">
                  {p.live > 0 ? (
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (p.furthest / total) * 100)}%` }} /></div>
                      <span className="text-xs tabular-nums text-muted-foreground">{Math.min(100, Math.round((p.furthest / total) * 100))}%</span>
                    </div>
                  ) : "—"}
                </td>
                <td className="px-3 py-2 tabular-nums">{p.replay ? mins(p.replay) : "—"}</td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-sm text-muted-foreground">No one here.</td></tr>}
          </tbody>
        </table>
      </div>
      {shown.length > 500 && <p className="mt-2 text-xs text-muted-foreground">Showing the first 500. Export the CSV for everyone.</p>}
    </div>
  );
}

function Title() {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2"><Eye className="h-4 w-4 text-primary" /><h2 className="text-base font-semibold">Who watched</h2></div>
      <p className="text-xs text-muted-foreground">From people who opened their personal webinar link. Updates every minute.</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground">{sub}</div>
    </div>
  );
}
