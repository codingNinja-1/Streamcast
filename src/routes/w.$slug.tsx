import { createFileRoute, notFound, Link, Outlet, useMatchRoute, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Calendar, Video, Check, Repeat, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { isAutomationPaused } from "@/lib/automation-paused";
import { oneOffHasEnded } from "@/lib/registration-closed";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { isCompleteEmail, INCOMPLETE_EMAIL_MESSAGE } from "@/lib/email-address";
import { trackWebinarEvent } from "@/lib/pixels";
import { captureSource, saveSource } from "@/lib/traffic-source";
import { formatScheduled } from "@/components/webinar-status";
import { GearSpinner } from "@/components/gear-spinner";
import { isJit, nextJitSession } from "@/lib/jit-sessions";
import { COUNTRIES, flag, withCountryCode } from "@/lib/countries";
import { formatSessionTime } from "@/lib/session-time";

type Webinar = {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  scheduled_at: string;
  duration_min: number;
  cover_url: string | null;
  status: string;
  is_automated: boolean;
  timezone: string;
  live_started_at: string | null;
  recurrence: unknown;
};
type Occurrence = { id: string; starts_at: string; status: string };

export const Route = createFileRoute("/w/$slug")({
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("webinars")
      .select("id,title,slug,description,scheduled_at,duration_min,cover_url,status,is_automated,timezone,live_started_at,recurrence")
      .eq("slug", params.slug)
      .neq("status", "draft")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    return { webinar: data as Webinar };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.webinar.title} — Live webinar` },
          { name: "description", content: loaderData.webinar.description?.slice(0, 160) ?? "Register for this live webinar." },
          { property: "og:title", content: loaderData.webinar.title },
          { property: "og:description", content: loaderData.webinar.description?.slice(0, 160) ?? "" },
        ]
      : [],
  }),
  component: PublicRegistration,
  // Shown if the webinar takes a moment to load on an in-app navigation.
  pendingComponent: () => (
    <div className="grid min-h-screen place-items-center bg-hero"><GearSpinner size={44} /></div>
  ),
  errorComponent: () => <div className="grid min-h-screen place-items-center text-muted-foreground">Webinar not found.</div>,
  notFoundComponent: () => <div className="grid min-h-screen place-items-center text-muted-foreground">Webinar not found.</div>,
});

// Router shell: for child routes (/live, /embed, /replay) render the Outlet;
// otherwise render the registration form. Kept hook-free below the conditional
// returns so its hook count never changes between renders — the registration
// form's hooks live in RegistrationForm, which only mounts on this route.
// (Previously the form's hooks sat after these early returns, so navigating
// from the form to a child route changed the hook count and crashed with
// React error #300, surfacing as a misleading "Webinar not found".)
function PublicRegistration() {
  const { slug } = Route.useParams();
  const matchRoute = useMatchRoute();
  // The host's ad pixels (Pro) get a PageView on every page of this webinar:
  // registration, embed, live room and replay all render through this shell.
  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    captureSource(slug); // remember how they arrived, before they navigate anywhere
    trackWebinarEvent(slug, "PageView");
  }, [slug, pathname]);
  if (matchRoute({ to: "/w/$slug/live", params: { slug } })) return <Outlet />;
  if (matchRoute({ to: "/w/$slug/embed", params: { slug } })) return <Outlet />;
  if (matchRoute({ to: "/w/$slug/replay", params: { slug } })) return <Outlet />;
  return <RegistrationForm />;
}

function RegistrationForm() {
  const { webinar } = Route.useLoaderData();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [countryIso, setCountryIso] = useState("NG");
  const country = COUNTRIES.find((c) => c.iso === countryIso) ?? COUNTRIES[0];
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string } | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [selectedOcc, setSelectedOcc] = useState<string | null>(null);
  // "Today"/"Tomorrow" only after mount: the server copy is cached.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Recurring webinars fetch their session times after the page arrives; until
  // then the form shows a turning gear rather than "No upcoming sessions".
  const [occLoaded, setOccLoaded] = useState(!webinar.is_automated);
  // "Starts every few minutes": refresh the upcoming sessions every minute.
  const jit = isJit(webinar);
  const [occTick, setOccTick] = useState(0);
  useEffect(() => {
    if (!jit) return;
    const iv = setInterval(() => setOccTick((n) => n + 1), 60_000);
    return () => clearInterval(iv);
  }, [jit]);

  // Load occurrences for automated webinars
  useEffect(() => {
    if (!webinar.is_automated) return;
    let cancelled = false;
    (async () => {
      const [{ data: occ }, paused] = await Promise.all([
        supabase
          .from("webinar_occurrences")
          .select("id,starts_at,status")
          .eq("webinar_id", webinar.id)
          .gt("starts_at", new Date().toISOString())
          .order("starts_at", { ascending: true })
          .limit(20),
        isAutomationPaused(webinar.id),
      ]);
      if (cancelled) return;
      const data = paused ? [] : ((occ as Occurrence[]) ?? []);
      setOccurrences(data);
      if (data.length > 0 && !jit) setSelectedOcc((cur) => (cur && data.some((o) => o.id === cur) ? cur : data[0].id));
      setOccLoaded(true);
    })().catch(() => { if (!cancelled) setOccLoaded(true); }); // never leave the gear spinning
    return () => { cancelled = true; };
  }, [webinar.id, webinar.is_automated, jit, occTick]);

  // Live countdown - based on selected occurrence (automated) or scheduled_at (one-off)
  const targetTime = useMemo(() => {
    if (webinar.is_automated) {
      const sel = occurrences.find((o) => o.id === selectedOcc);
      return sel ? new Date(sel.starts_at).getTime() : 0;
    }
    return new Date(webinar.scheduled_at).getTime();
  }, [webinar, occurrences, selectedOcc]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Always the next session at least 2 minutes away; moves on as time passes.
  useEffect(() => {
    if (jit) setSelectedOcc(nextJitSession(occurrences, now)?.id ?? null);
  }, [jit, now, occurrences]);
  const diff = Math.max(0, targetTime - now);
  const nextShown = jit ? occurrences.find((o) => o.id === selectedOcc) : occurrences[0];
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (webinar.is_automated && !selectedOcc) return toast.error("Please pick a time.");
    if (!isCompleteEmail(email)) return toast.error(INCOMPLETE_EMAIL_MESSAGE);
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("register_for_webinar", {
        _webinar_id: webinar.id,
        _email: email,
        _name: name || undefined,
        _phone: withCountryCode(country.code, phone) ?? undefined,
        _occurrence_id: webinar.is_automated ? (selectedOcc ?? undefined) : undefined,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.join_token) throw new Error("Registration failed");
      setDone({ token: row.join_token });
      void saveSource(webinar.slug, row.join_token);
      trackWebinarEvent(webinar.slug, "Lead", { content_name: webinar.title });
    } catch (err: unknown) {
      // Supabase errors are plain objects, not Error instances; show their message.
      toast.error((err as { message?: string } | null)?.message || "Could not register");
    } finally {
      setBusy(false);
    }
  }

  // "Today, 5:35 PM WAT" in the webinar's time zone, like the embed.
  const fmt = (iso: string) => formatSessionTime(iso, webinar.timezone, mounted);

  return (
    <div className="min-h-screen bg-hero">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 md:grid-cols-5 md:py-20">
        <div className="md:col-span-3">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/50 px-3 py-1 text-xs text-muted-foreground">
            {webinar.is_automated ? <Repeat className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
            {webinar.is_automated ? "Recurring webinar" : "Live webinar"}
          </div>
          <h1 className="text-balance text-4xl font-semibold tracking-tight md:text-5xl">{webinar.title}</h1>
          {webinar.description && (
            <p className="mt-4 whitespace-pre-line text-lg text-muted-foreground">{webinar.description}</p>
          )}

          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <InfoCard
              icon={<Calendar className="h-4 w-4" />}
              label={webinar.is_automated ? "Next session" : "When"}
              value={webinar.is_automated
                ? (nextShown ? fmt(nextShown.starts_at) : "TBA")
                : formatScheduled(webinar.scheduled_at)}
            />
          </div>

          {diff > 0 && (
            <div className="mt-8 grid grid-cols-4 gap-3">
              {[
                { v: days, l: "Days" },
                { v: hours, l: "Hours" },
                { v: mins, l: "Min" },
                { v: secs, l: "Sec" },
              ].map(({ v, l }) => (
                <div key={l} className="rounded-xl border border-border bg-card p-4 text-center shadow-card">
                  <div className="text-3xl font-semibold text-foreground">{String(v).padStart(2, "0")}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{l}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="md:col-span-2">
          <div className="sticky top-6 rounded-2xl border border-border bg-card p-6 shadow-card">
            {done ? (
              <div className="text-center">
                <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-success/15 text-success">
                  <Check className="h-6 w-6" />
                </div>
                <h2 className="text-xl font-semibold">You're registered</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  We've emailed you a confirmation. Save your join link below.
                </p>
                <div className="mt-4 rounded-lg bg-muted p-3 text-left">
                  <div className="text-xs text-muted-foreground">Your join link</div>
                  <code className="mt-1 block break-all text-xs">
                    {window.location.origin}/w/{webinar.slug}/live?t={done.token}
                  </code>
                </div>
                <Link
                  to="/w/$slug/live"
                  params={{ slug: webinar.slug }}
                  search={{ t: done.token }}
                  className="mt-4 inline-flex w-full items-center justify-center rounded-md bg-gradient-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-glow hover:opacity-90"
                >
                  Open webinar room
                </Link>
              </div>
            ) : oneOffHasEnded(webinar) ? (
              <div className="text-center">
                <h2 className="text-xl font-semibold">This webinar has ended</h2>
                <p className="mt-2 text-sm text-muted-foreground">Registration is closed.</p>
              </div>
            ) : !occLoaded ? (
              <div className="py-16">
                <GearSpinner size={40} label="Loading the form" />
              </div>
            ) : (
              <>
                <h2 className="text-xl font-semibold">Save your seat</h2>
                <p className="mt-1 text-sm text-muted-foreground">It's free. We'll send a reminder email before it starts.</p>
                <form onSubmit={register} className="mt-5 space-y-4">
                  {webinar.is_automated && !jit && (
                    <div className="space-y-1.5">
                      <Label>Pick a time</Label>
                      {occurrences.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No upcoming sessions yet — check back soon.</p>
                      ) : (
                        <select
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          value={selectedOcc ?? ""}
                          onChange={(e) => setSelectedOcc(e.target.value)}
                        >
                          {occurrences.map((o) => (
                            <option key={o.id} value={o.id} suppressHydrationWarning>{fmt(o.starts_at)}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="r-name">Your name</Label>
                    <Input id="r-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="r-email">Email</Label>
                    <Input id="r-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="r-phone">WhatsApp number</Label>
                    <div className="flex gap-2">
                      {/* Shows "🇳🇬 +234"; the real select sits on top, invisible,
                          so tapping opens the full country list. */}
                      <div className="relative flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-sm">
                        <span aria-hidden>{flag(country.iso)}</span>
                        <span>+{country.code}</span>
                        <ChevronDown aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
                        <select
                          aria-label="Country code"
                          value={countryIso}
                          onChange={(e) => setCountryIso(e.target.value)}
                          className="absolute inset-0 w-full cursor-pointer opacity-0"
                          style={{ fontSize: 16 }}
                        >
                          {COUNTRIES.map((c) => <option key={c.iso} value={c.iso}>{c.name} (+{c.code})</option>)}
                        </select>
                      </div>
                      <Input id="r-phone" type="tel" inputMode="tel" autoComplete="tel-national" className="min-w-0 flex-1" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={country.iso === "NG" ? "0803 123 4567" : "Your number"} />
                    </div>
                  </div>
                  <Button type="submit" disabled={busy || (webinar.is_automated && (jit ? !selectedOcc : occurrences.length === 0))} className="w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
                    {busy ? "Registering…" : "Register for free"}
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4 shadow-card">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">{icon} {label}</div>
      <div className="mt-1 font-medium">{value}</div>
    </div>
  );
}
