import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Plus, Radio, Users, CalendarClock, Copy, ExternalLink, Mail, Upload, Link2, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { PageHeader, StatTile } from "@/components/page-header";
import { scheduleLine, thumbnailUrl } from "@/lib/webinar-display";

export const Route = createFileRoute("/_app/dashboard/")({
  component: Dashboard,
});

type Occ = { id: string; webinar_id: string; starts_at: string; ends_at: string; status: string };
type Reg = { webinar_id: string; occurrence_id: string | null; registered_at: string };

const DAY = 86_400_000;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

// "Tonight · 8:00 PM", "Tomorrow · 9:00 AM", "Fri · 9:00 AM"
function whenLabel(iso: string) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.floor((d.getTime() - today.getTime()) / DAY);
  if (days <= 0) return `${d.getHours() >= 17 ? "Tonight" : "Today"} · ${time}`;
  if (days === 1) return `Tomorrow · ${time}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: "short" })} · ${time}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} · ${time}`;
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(iv); }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000), s = Math.floor((ms % 60_000) / 1000);
  const parts = h >= 24 ? [[Math.floor(h / 24), "D"], [h % 24, "H"], [m, "M"]] : [[h, "H"], [m, "M"], [s, "S"]];
  return (
    <div className="flex flex-wrap gap-2">
      {parts.map(([v, u]) => (
        <div key={u as string} className="min-w-[64px] rounded-xl border border-border bg-background/60 px-3 py-2 text-center">
          <div className="font-display text-2xl font-bold tabular-nums">{String(v).padStart(2, "0")}</div>
          <div className="font-mono text-[10px] tracking-[0.2em] text-muted-foreground">{u}</div>
        </div>
      ))}
    </div>
  );
}

function Dashboard() {
  const { user } = useAuth();

  const { data: webinars, isLoading } = useQuery({
    queryKey: ["webinars", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("webinars")
        .select("*")
        .eq("host_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const ids = (webinars ?? []).map((w) => w.id);

  // Showings from now through the next 7 days (and any running now).
  const { data: occs } = useQuery({
    queryKey: ["dashboard-occs", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id, webinar_id, starts_at, ends_at, status")
        .in("webinar_id", ids)
        .in("status", ["live", "scheduled"])
        .gte("ends_at", new Date().toISOString())
        .lte("starts_at", new Date(Date.now() + 7 * DAY).toISOString())
        .order("starts_at", { ascending: true });
      return (data ?? []) as Occ[];
    },
    refetchInterval: 15_000,
  });

  const { data: regs } = useQuery({
    queryKey: ["dashboard-regs", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("registrations").select("webinar_id, occurrence_id, registered_at").in("webinar_id", ids).limit(20_000);
      return (data ?? []) as Reg[];
    },
  });

  const name = (user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.email?.split("@")[0] || "").split(" ")[0];
  const list = webinars ?? [];
  const now = Date.now();

  // Next showing per webinar (a running one wins), plus one-off webinars' own times.
  const nextByWebinar = new Map<string, { starts_at: string; live: boolean; occId?: string }>();
  for (const o of occs ?? []) {
    const cur = nextByWebinar.get(o.webinar_id);
    if (!cur || (!cur.live && o.status === "live")) nextByWebinar.set(o.webinar_id, { starts_at: o.starts_at, live: o.status === "live", occId: o.id });
  }
  for (const w of list) {
    if (!(w as any).is_automated && w.scheduled_at && (w.status === "live" || new Date(w.scheduled_at).getTime() > now)) {
      nextByWebinar.set(w.id, { starts_at: w.scheduled_at, live: w.status === "live" });
    }
  }
  const liveIds = [...nextByWebinar.entries()].filter(([, n]) => n.live).map(([id]) => id);
  const upNext = [...nextByWebinar.entries()].filter(([, n]) => !n.live).sort((a, b) => a[1].starts_at.localeCompare(b[1].starts_at))[0];

  const regsByWebinar = new Map<string, number>();
  const regsByOcc = new Map<string, number>();
  let regs7 = 0, regsPrev7 = 0;
  for (const r of regs ?? []) {
    regsByWebinar.set(r.webinar_id, (regsByWebinar.get(r.webinar_id) ?? 0) + 1);
    if (r.occurrence_id) regsByOcc.set(r.occurrence_id, (regsByOcc.get(r.occurrence_id) ?? 0) + 1);
    const age = now - new Date(r.registered_at).getTime();
    if (age < 7 * DAY) regs7++; else if (age < 14 * DAY) regsPrev7++;
  }
  const showings7 = (occs ?? []).length + list.filter((w) => !(w as any).is_automated && w.scheduled_at && new Date(w.scheduled_at).getTime() > now && new Date(w.scheduled_at).getTime() < now + 7 * DAY).length;
  const regDelta = regs7 - regsPrev7;

  async function copyLink(slug: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/w/${slug}`);
    toast.success("Registration link copied");
  }

  const upNextWebinar = upNext ? list.find((w) => w.id === upNext[0]) : null;

  return (
    <div className="w-full p-6 font-display md:p-8">
      <PageHeader
        eyebrow={new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        subtitle={list.length ? `${list.length} webinar${list.length === 1 ? "" : "s"} · ${showings7} showing${showings7 === 1 ? "" : "s"} in the next 7 days` : "Let's set up your first webinar."}
        actions={
          <Link to="/dashboard/new">
            <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
              <Plus className="mr-1 h-4 w-4" /> New webinar
            </Button>
          </Link>
        }
      />

      {isLoading ? (
        <div className="grid place-items-center py-20 text-muted-foreground">Loading…</div>
      ) : !list.length ? (
        <EmptyState />
      ) : (
        <div className="space-y-8">
          {/* Numbers for the week */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="LIVE NOW" value={liveIds.length} tone={liveIds.length ? "live" : "default"} icon={<Radio className="h-4 w-4" />} hint={liveIds.length ? "Showing right now" : "Nothing running"} />
            <StatTile label="NEXT 7 DAYS" value={showings7} icon={<CalendarClock className="h-4 w-4" />} hint="Showings scheduled" />
            <StatTile
              label="REGISTERED · 7 DAYS"
              value={regs7}
              tone={regDelta > 0 ? "good" : "default"}
              icon={<Users className="h-4 w-4" />}
              hint={regsPrev7 || regs7 ? `${regDelta >= 0 ? "+" : ""}${regDelta} vs the week before` : "No sign-ups yet"}
            />
            <StatTile label="ALL REGISTRANTS" value={(regs ?? []).length.toLocaleString()} icon={<Mail className="h-4 w-4" />} hint="Across your webinars" />
          </div>

          {/* Live now */}
          {liveIds.map((id) => {
            const w = list.find((x) => x.id === id)!;
            return (
              <div key={id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-live/40 bg-live/5 p-4 md:p-5">
                <span className="rounded-full bg-live px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.18em] text-live-foreground">● LIVE</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-lg font-bold">{w.title}</div>
                  <div className="font-mono text-xs tracking-[0.14em] text-muted-foreground">{w.duration_min} MIN · {scheduleLine(w)}</div>
                </div>
                <Link to="/dashboard/webinars/$id" params={{ id }}><Button variant="outline">Showings</Button></Link>
                <Link to="/dashboard/webinars/$id/live" params={{ id }}>
                  <Button className="bg-live text-live-foreground hover:bg-live/90"><Radio className="mr-1.5 h-4 w-4" /> Enter room</Button>
                </Link>
              </div>
            );
          })}

          {/* Up next */}
          {upNext && upNextWebinar && (
            <section className="grid items-center gap-6 overflow-hidden rounded-3xl border border-border bg-card/60 p-5 lg:grid-cols-[minmax(0,340px)_1fr] md:p-6" style={{ backgroundImage: "radial-gradient(600px 300px at 90% 0%, oklch(0.70 0.20 252 / 0.14), transparent 70%)" }}>
              <Thumb w={upNextWebinar} className="aspect-video w-full rounded-2xl" />
              <div className="min-w-0 space-y-4">
                <div>
                  <div className="font-mono text-[11px] font-semibold tracking-[0.2em] text-primary">UP NEXT · {whenLabel(upNext[1].starts_at).toUpperCase()}</div>
                  <h2 className="mt-1.5 line-clamp-2 text-2xl font-bold tracking-tight md:text-3xl">{upNextWebinar.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {upNext[1].occId ? `${regsByOcc.get(upNext[1].occId) ?? 0} registered for this showing` : `${regsByWebinar.get(upNextWebinar.id) ?? 0} registered`}
                  </p>
                </div>
                <Countdown to={upNext[1].starts_at} />
                <div className="flex flex-wrap gap-2">
                  <Link to="/dashboard/webinars/$id" params={{ id: upNextWebinar.id }}>
                    <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">Open showings <ArrowRight className="ml-1 h-4 w-4" /></Button>
                  </Link>
                  <Button variant="outline" onClick={() => copyLink(upNextWebinar.slug)}><Copy className="mr-1.5 h-4 w-4" /> Copy registration link</Button>
                </div>
              </div>
            </section>
          )}

          {/* All webinars */}
          <section>
            <h2 className="mb-4 font-mono text-xs font-semibold tracking-[0.18em] text-muted-foreground">YOUR WEBINARS</h2>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {list.map((w) => {
                const next = nextByWebinar.get(w.id);
                return (
                  <Link
                    key={w.id}
                    to="/dashboard/webinars/$id"
                    params={{ id: w.id }}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card/70 transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-glow"
                  >
                    <div className="relative">
                      <Thumb w={w} className="aspect-video w-full" />
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/70 to-transparent" />
                      <span className={`absolute left-3 top-3 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-[0.15em] ${next?.live ? "bg-live text-live-foreground" : w.status === "draft" ? "bg-muted text-muted-foreground" : "bg-background/80 text-foreground backdrop-blur"}`}>
                        {next?.live ? "● LIVE" : w.status === "draft" ? "DRAFT" : (w as any).is_automated && (w as any).automation_paused_at ? "PAUSED · RENEW PRO" : next ? whenLabel(next.starts_at).toUpperCase() : "NO UPCOMING SHOWING"}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col gap-3 p-4">
                      <div className="min-w-0">
                        <h3 className="truncate text-lg font-bold tracking-tight">{w.title}</h3>
                        <p className="mt-1 truncate font-mono text-[11px] tracking-[0.12em] text-muted-foreground">{w.duration_min} MIN · {scheduleLine(w)}</p>
                      </div>
                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                          <Users className="h-4 w-4" /> {(regsByWebinar.get(w.id) ?? 0).toLocaleString()} registered
                        </span>
                        <span className="flex gap-1">
                          <button
                            type="button"
                            title="Copy registration link"
                            aria-label="Copy registration link"
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); copyLink(w.slug); }}
                            className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Open the registration page"
                            aria-label="Open the registration page"
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(`/w/${w.slug}`, "_blank", "noopener"); }}
                            className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </button>
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
              <Link
                to="/dashboard/new"
                className="grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-border text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              >
                <span className="flex flex-col items-center gap-2 text-sm font-medium">
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/15 text-primary"><Plus className="h-5 w-5" /></span>
                  New webinar
                </span>
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Thumb({ w, className }: { w: any; className?: string }) {
  const src = thumbnailUrl(w);
  const [broken, setBroken] = useState(false); // e.g. the video was deleted from Mux
  return src && !broken ? (
    <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className={`object-cover ${className ?? ""}`} />
  ) : (
    <div className={`grid place-items-center bg-gradient-to-br from-primary/25 via-card to-background ${className ?? ""}`}>
      <span className="font-mono text-[11px] tracking-[0.2em] text-muted-foreground">NO VIDEO YET</span>
    </div>
  );
}

function EmptyState() {
  const steps = [
    { icon: <Upload className="h-5 w-5" />, title: "Add your video", text: "Upload your recording or paste a YouTube link. A phone recording is fine." },
    { icon: <CalendarClock className="h-5 w-5" />, title: "Pick a schedule", text: "Daily, several times a day, or weekly. Reminder emails go out on their own." },
    { icon: <Link2 className="h-5 w-5" />, title: "Share one link", text: "Post your registration link on your status, bio or ads." },
  ];
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card/60 p-8 md:p-12" style={{ backgroundImage: "radial-gradient(700px 300px at 50% 0%, oklch(0.70 0.20 252 / 0.16), transparent 70%)" }}>
      <div className="mx-auto max-w-2xl text-center">
        <div className="font-mono text-[11px] font-semibold tracking-[0.2em] text-primary">YOUR FIRST WEBINAR</div>
        <h2 className="mt-2 text-3xl font-bold tracking-tight">Record once. Present every night.</h2>
        <p className="mt-2 text-muted-foreground">Three steps, set up once. It takes about ten minutes.</p>
      </div>
      <div className="mx-auto mt-8 grid max-w-4xl gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <div key={s.title} className="rounded-2xl border border-border bg-background/50 p-5">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/15 text-primary">{s.icon}</span>
              <span className="font-mono text-xs text-muted-foreground">STEP {i + 1}</span>
            </div>
            <h3 className="mt-4 font-semibold">{s.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 text-center">
        <Link to="/dashboard/new">
          <Button size="lg" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            <Plus className="mr-1 h-4 w-4" /> Create your first webinar
          </Button>
        </Link>
      </div>
    </div>
  );
}
