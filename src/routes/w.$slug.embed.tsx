import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { isAutomationPaused } from "@/lib/automation-paused";
import { oneOffHasEnded } from "@/lib/registration-closed";
import { toast } from "sonner";
import { isCompleteEmail, INCOMPLETE_EMAIL_MESSAGE } from "@/lib/email-address";
import { trackWebinarEvent } from "@/lib/pixels";
import { saveSource } from "@/lib/traffic-source";
import { isJit, nextJitSession } from "@/lib/jit-sessions";
import { COUNTRIES, flag, withCountryCode } from "@/lib/countries";

type Webinar = {
  id: string;
  title: string;
  slug: string;
  scheduled_at: string;
  duration_min: number;
  is_automated: boolean;
  timezone: string;
  status: string;
  live_started_at: string | null;
  recurrence: unknown;
};
type Occurrence = { id: string; starts_at: string };

// Customization comes from the iframe URL's query string, so hosts can style the
// embed to match their sales page without any stored config.
// Query params drive the styling. The router parses bare values (e.g. `1` →
// number). Keep whatever type it parsed rather than coercing to string: a
// coerced value serialises differently (`phone="1"`), which makes the router
// redirect to the rewritten URL and costs every embed load a second request.
// Values are stringified where they're used; .catch() keeps a stray param
// from ever 500-ing the embed.
const loose = z.union([z.string(), z.number(), z.boolean()]).optional().catch(undefined);
const search = z.object({
  accent: loose,   // hex, with or without leading #
  theme: z.enum(["light", "dark"]).optional().catch(undefined),
  btn: loose,
  headline: loose,
  countdown: loose, // text above the timer; default "Class starts in"
  country: loose,   // default calling-code country for the phone field, e.g. GH
  phone: loose,    // 1 shows a phone field
});
const str = (v: string | number | boolean | undefined, max = 200) => (v === undefined ? undefined : String(v).slice(0, max));

export const Route = createFileRoute("/w/$slug/embed")({
  validateSearch: search,
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("webinars")
      .select("id,title,slug,scheduled_at,duration_min,is_automated,timezone,status,live_started_at,recurrence")
      .eq("slug", params.slug)
      .neq("status", "draft")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    const webinar = data as Webinar;
    // Load the upcoming sessions here too, so the server-rendered form already
    // has its session picker instead of filling it in after a second request.
    let occurrences: Occurrence[] = [];
    if (webinar.is_automated) {
      const [{ data: occ }, paused] = await Promise.all([
        supabase
          .from("webinar_occurrences")
          .select("id,starts_at")
          .eq("webinar_id", webinar.id)
          .gt("starts_at", new Date().toISOString())
          .order("starts_at", { ascending: true })
          .limit(20),
        isAutomationPaused(webinar.id),
      ]);
      occurrences = paused ? [] : ((occ as Occurrence[]) ?? []);
    }
    return { webinar, occurrences };
  },
  // The form is the same for every visitor, so let the CDN serve it from the
  // edge: fresh for a minute, then served stale while it revalidates. The
  // client re-fetches sessions on load, so a cached copy never shows old times
  // for long.
  headers: () => ({
    "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=86400",
  }),
  component: EmbedForm,
  errorComponent: () => (
    <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Webinar not found.</div>
  ),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Webinar not found.</div>
  ),
});

function sanitizeHex(v: string | undefined, fallback: string): string {
  if (!v) return fallback;
  const h = v.replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(h) || /^[0-9a-fA-F]{3}$/.test(h) ? `#${h}` : fallback;
}

function EmbedForm() {
  const { webinar: loadedWebinar, occurrences: initialOccurrences } = Route.useLoaderData();
  // The server-rendered form can come from the edge cache (up to a day stale
  // while it revalidates), so re-read the webinar once in the browser: a host
  // who just changed the date sees it on the first visit, not the second.
  const [webinar, setWebinar] = useState<Webinar>(loadedWebinar);
  useEffect(() => {
    setWebinar(loadedWebinar);
    let cancelled = false;
    void supabase
      .from("webinars")
      .select("id,title,slug,scheduled_at,duration_min,is_automated,timezone,status,live_started_at,recurrence")
      .eq("id", loadedWebinar.id)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled && data) setWebinar(data as Webinar); });
    return () => { cancelled = true; };
  }, [loadedWebinar]);
  const raw = Route.useSearch();
  const theme = raw.theme ?? "light";
  const accent = str(raw.accent, 7);
  const btn = str(raw.btn, 40);
  const headline = str(raw.headline, 120);
  const countdownLabel = str(raw.countdown, 60)?.trim() || "Class starts in";
  const phone = str(raw.phone, 5);

  const p = theme === "dark"
    ? { bg: "#141d33", text: "#f1f5f9", muted: "#94a3b8", border: "#2b3958", inputBg: "#0f1729", inputBorder: "#334155", box: "#0f1729" }
    : { bg: "#ffffff", text: "#0f172a", muted: "#64748b", border: "#e5e7eb", inputBg: "#ffffff", inputBorder: "#cbd5e1", box: "#f8fafc" };
  const brand = sanitizeHex(accent, "#3b82f6");
  const buttonLabel = btn?.trim() || "Register for free";
  const showPhone = phone === "1";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNum, setPhoneNum] = useState("");
  const [countryIso, setCountryIso] = useState(() => {
    const want = str(raw.country, 2)?.toUpperCase();
    return COUNTRIES.some((c) => c.iso === want) ? want! : "NG";
  });
  const country = COUNTRIES.find((c) => c.iso === countryIso) ?? COUNTRIES[0];
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string } | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>(initialOccurrences);
  const [selectedOcc, setSelectedOcc] = useState<string | null>(initialOccurrences[0]?.id ?? null);
  // "Starts every few minutes": refresh the upcoming sessions every minute.
  const jit = isJit(webinar);
  const [occTick, setOccTick] = useState(0);
  useEffect(() => {
    if (!jit) return;
    const iv = setInterval(() => setOccTick((n) => n + 1), 60_000);
    return () => clearInterval(iv);
  }, [jit]);

  useEffect(() => {
    if (!webinar.is_automated) return;
    (async () => {
      const [{ data }, paused] = await Promise.all([
        supabase
          .from("webinar_occurrences")
          .select("id,starts_at")
          .eq("webinar_id", webinar.id)
          .gt("starts_at", new Date().toISOString())
          .order("starts_at", { ascending: true })
          .limit(20),
        isAutomationPaused(webinar.id),
      ]);
      const list = paused ? [] : ((data as Occurrence[]) ?? []);
      setOccurrences(list);
      // Keep the visitor's choice if it's still upcoming; otherwise pick the next one.
      if (!jit) setSelectedOcc((cur) => (cur && list.some((o) => o.id === cur) ? cur : list[0]?.id ?? null));
    })();
  }, [webinar.id, webinar.is_automated, jit, occTick]);

  // The server can't know the visitor's locale or time zone, so the first
  // render uses a fixed format; once mounted, times switch to the visitor's own.
  // Times are shown in the webinar's time zone, so say which one ("WAT").
  // "Today, 5:10 PM WAT" / "Tomorrow, 9:00 AM WAT" / "Wed 2 Dec, 7:00 PM WAT",
  // in the webinar's time zone.
  function fmt(iso: string) {
    const tz = webinar.timezone || (mounted ? undefined : "UTC");
    const d = new Date(iso);
    const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
    const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(d);
    // Relative words only once mounted: the server copy is cached, so "today" could be stale.
    const today = mounted ? day(new Date()) : null;
    const tomorrow = mounted ? day(new Date(Date.now() + 86_400_000)) : null;
    const date = day(d) === today ? "Today"
      : day(d) === tomorrow ? "Tomorrow"
      : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(d);
    const when = `${date}, ${time}`;
    return tz ? `${when} ${zoneLabel(tz, iso)}` : when;
  }

  const targetTime = useMemo(() => {
    if (webinar.is_automated) {
      const sel = occurrences.find((o) => o.id === selectedOcc);
      return sel ? new Date(sel.starts_at).getTime() : 0;
    }
    return new Date(webinar.scheduled_at).getTime();
  }, [webinar, occurrences, selectedOcc]);

  // null until mounted: the countdown depends on the visitor's clock, so it is
  // only rendered in the browser (a cached server copy would show a stale time).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Always the next session at least 2 minutes away; moves on as time passes.
  useEffect(() => {
    if (jit && now !== null) setSelectedOcc(nextJitSession(occurrences, now)?.id ?? null);
  }, [jit, now, occurrences]);
  const mounted = now !== null;
  const diff = mounted ? Math.max(0, targetTime - now) : 0;
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  const showCountdown = diff > 0;
  const jitShown = jit ? occurrences.find((o) => o.id === selectedOcc) : undefined;

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (webinar.is_automated && !selectedOcc) return toast.error("Please pick a session.");
    if (!isCompleteEmail(email)) return toast.error(INCOMPLETE_EMAIL_MESSAGE);
    // Open the webinar room (countdown, then the session) in a new tab. The tab
    // has to open now, during the tap: browsers block tabs opened after the
    // registration request returns. It's pointed at the room once that's done,
    // and closed if registration fails. If it's blocked anyway, the "Open
    // webinar room" button below still works.
    let roomTab: Window | null = null;
    try {
      roomTab = window.open("", "_blank");
      if (roomTab) {
        roomTab.document.title = webinar.title;
        roomTab.document.body.innerHTML = '<p style="font:16px system-ui,sans-serif;text-align:center;margin-top:40vh;color:#555">Taking you to your webinar room…</p>';
      }
    } catch { roomTab = null; }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("register_for_webinar", {
        _webinar_id: webinar.id,
        _email: email,
        _name: name || undefined,
        _phone: showPhone ? (withCountryCode(country.code, phoneNum) ?? undefined) : undefined,
        _occurrence_id: webinar.is_automated ? (selectedOcc ?? undefined) : undefined,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.join_token) throw new Error("Registration failed");
      setDone({ token: row.join_token });
      if (roomTab) {
        roomTab.opener = null;
        roomTab.location.href = `${window.location.origin}/w/${webinar.slug}/live?t=${row.join_token}`;
      }
      void saveSource(webinar.slug, row.join_token);
      trackWebinarEvent(webinar.slug, "Lead", { content_name: webinar.title });
      window.parent?.postMessage(
        { type: "webinar:registered", slug: webinar.slug, token: row.join_token },
        "*",
      );
    } catch (err) {
      roomTab?.close();
      roomTab = null;
      // Supabase errors are plain objects, not Error instances; show their message.
      toast.error((err as { message?: string } | null)?.message || "Could not register");
    } finally {
      setBusy(false);
    }
  }

  // The page around the card is see-through (styles.css, keyed on
  // data-convo-embed). This repeats it inline for browsers without :has().
  useEffect(() => {
    const els = [document.documentElement, document.body];
    els.forEach((el) => { el.style.background = "transparent"; });
    document.documentElement.style.colorScheme = "normal";
  }, []);

  // Report the form's real height so the host page's snippet can size the
  // iframe to fit: no inner scrollbar, whatever fields, headline or countdown
  // are on, and after the "You're registered" view swaps in.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || window.parent === window) return;
    const send = () => window.parent.postMessage({ type: "convo:embed-height", slug: webinar.slug, height: Math.ceil(el.getBoundingClientRect().height) }, "*");
    send();
    const ro = new ResizeObserver(send);
    ro.observe(el);
    return () => ro.disconnect();
  }, [webinar.slug]);

  // Snippets pasted before the auto-resize script have a fixed iframe height
  // (400 or 460px) that a form with a headline, countdown and phone field
  // outgrows, leaving a scrollbar. When the frame is shorter than the form,
  // tighten the spacing so it fits; loosen again if the frame grows to the
  // full height.
  const [compact, setCompact] = useState(false);
  const fullHeightRef = useRef(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || window.parent === window) return;
    const check = () => {
      const h = el.getBoundingClientRect().height;
      if (!compact) {
        fullHeightRef.current = h;
        if (h > window.innerHeight + 1) setCompact(true);
      } else if (window.innerHeight >= fullHeightRef.current) {
        setCompact(false);
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    window.addEventListener("resize", check);
    return () => { ro.disconnect(); window.removeEventListener("resize", check); };
  }, [compact]);
  const sp = compact
    ? { outer: 4, card: 14, gap: 7, input: 34, rule: 8, label: 2, button: 38, foot: 6 }
    : { outer: 12, card: 20, gap: 10, input: 38, rule: 12, label: 4, button: 42, foot: 12 };

  const joinUrl = done ? `${window.location.origin}/w/${webinar.slug}/live?t=${done.token}` : "";

  const inputStyle: React.CSSProperties = {
    width: "100%", height: sp.input, borderRadius: 8, padding: "0 10px", fontSize: 14,
    background: p.inputBg, color: p.text, border: `1px solid ${p.inputBorder}`, outline: "none",
  };
  const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 500, color: p.muted, display: "block", marginBottom: sp.label };

  return (
    <div ref={rootRef} data-convo-embed="" style={{ background: "transparent", padding: sp.outer, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
      <div style={{ width: "100%", borderRadius: 16, border: `1px solid ${p.border}`, background: p.bg, padding: sp.card, boxSizing: "border-box" }}>
        {headline?.trim() && (
          <div style={{ marginBottom: 4, fontSize: 17, fontWeight: 700, color: p.text }}>{headline.trim()}</div>
        )}

        {/* A one-off's date, or the next every-few-minutes session; other
            automated webinars show theirs in the session picker. */}
        {(jit ? !!jitShown : !webinar.is_automated) && !done && !oneOffHasEnded(webinar) && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 600, color: p.text }}>
            <CalendarDays style={{ height: 16, width: 16, color: brand, flexShrink: 0 }} />
            <span suppressHydrationWarning>{fmt(jit ? jitShown!.starts_at : webinar.scheduled_at)}</span>
          </div>
        )}

        {showCountdown && (
          <div style={{ marginTop: 12, textAlign: "center", fontSize: 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: p.muted }}>
            {countdownLabel}
          </div>
        )}
        {showCountdown && (
          <div style={{ marginTop: 6, display: "flex", gap: 8 }}>
            {/* Days only when there are any: short waits get three big boxes. */}
            {[{ v: days, l: "days" }, { v: hours, l: "hours" }, { v: mins, l: "mins" }, { v: secs, l: "secs" }]
              .filter(({ l, v }) => l !== "days" || v > 0)
              .map(({ v, l }) => (
                <div key={l} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", borderRadius: 10, border: `1px solid ${p.border}`, background: p.box, padding: compact ? "8px 0 6px" : "12px 0 8px" }}>
                  <span style={{ fontSize: compact ? 24 : 30, lineHeight: 1.1, fontWeight: 700, color: p.text, fontVariantNumeric: "tabular-nums" }}>{String(v).padStart(2, "0")}</span>
                  <span style={{ marginTop: 4, fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: p.muted }}>{l}</span>
                </div>
              ))}
          </div>
        )}

        <div style={{ margin: `${sp.rule}px 0`, height: 1, background: p.border }} />

        {done ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ margin: "0 auto 12px", display: "grid", placeItems: "center", height: 40, width: 40, borderRadius: 999, background: `${brand}22`, color: brand }}>
              <Check style={{ height: 20, width: 20 }} />
            </div>
            <div style={{ fontWeight: 600, color: p.text }}>You're registered!</div>
            <p style={{ marginTop: 4, fontSize: 14, color: p.muted }}>Check your email for a confirmation and your personal join link.</p>
            <a href={joinUrl} target="_blank" rel="noreferrer"
              style={{ marginTop: 16, display: "inline-flex", width: "100%", alignItems: "center", justifyContent: "center", borderRadius: 8, background: brand, padding: "10px 16px", fontSize: 14, fontWeight: 600, color: "#fff", textDecoration: "none", boxSizing: "border-box" }}>
              Open webinar room
            </a>
          </div>
        ) : oneOffHasEnded(webinar) ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontWeight: 600, color: p.text }}>This webinar has ended</div>
            <p style={{ marginTop: 4, fontSize: 14, color: p.muted }}>Registration is closed.</p>
          </div>
        ) : (
          <form onSubmit={register} style={{ display: "flex", flexDirection: "column", gap: sp.gap }}>
            {webinar.is_automated && !jit && (
              <div>
                <label style={labelStyle}>Pick a session</label>
                {occurrences.length === 0 ? (
                  <p style={{ fontSize: 12, color: p.muted }}>No upcoming sessions yet.</p>
                ) : (
                  <select style={inputStyle} value={selectedOcc ?? ""} onChange={(e) => setSelectedOcc(e.target.value)}>
                    {occurrences.map((o) => <option key={o.id} value={o.id} suppressHydrationWarning>{fmt(o.starts_at)}</option>)}
                  </select>
                )}
              </div>
            )}
            <div>
              <label style={labelStyle} htmlFor="em-name">Your name</label>
              <input id="em-name" style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" />
            </div>
            <div>
              <label style={labelStyle} htmlFor="em-email">Email</label>
              <input id="em-email" type="email" required style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </div>
            {showPhone && (
              <div>
                <label style={labelStyle} htmlFor="em-phone">WhatsApp number</label>
                <div style={{ display: "flex", gap: 8 }}>
                  {/* Shows "🇳🇬 +234"; the real select sits on top, invisible, so
                      tapping opens the full country list. */}
                  <div style={{ ...inputStyle, position: "relative", width: "auto", flexShrink: 0, display: "flex", alignItems: "center", gap: 6, paddingRight: 8 }}>
                    <span aria-hidden>{flag(country.iso)}</span>
                    <span>+{country.code}</span>
                    <ChevronDown aria-hidden style={{ height: 14, width: 14, color: p.muted }} />
                    <select
                      aria-label="Country code"
                      value={countryIso}
                      onChange={(e) => setCountryIso(e.target.value)}
                      style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", cursor: "pointer", fontSize: 16 }}
                    >
                      {COUNTRIES.map((c) => <option key={c.iso} value={c.iso}>{c.name} (+{c.code})</option>)}
                    </select>
                  </div>
                  <input id="em-phone" type="tel" inputMode="tel" autoComplete="tel-national" style={{ ...inputStyle, flex: 1, minWidth: 0 }} value={phoneNum} onChange={(e) => setPhoneNum(e.target.value)} placeholder={country.iso === "NG" ? "0803 123 4567" : "Your number"} />
                </div>
              </div>
            )}
            <button type="submit" disabled={busy || (webinar.is_automated && (jit ? !selectedOcc : occurrences.length === 0))}
              style={{ height: sp.button, width: "100%", borderRadius: 8, border: "none", background: brand, color: "#fff", fontSize: 15, fontWeight: 600, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}>
              {busy ? "Registering…" : buttonLabel}
            </button>
          </form>
        )}

        <p style={{ marginTop: sp.foot, marginBottom: 0, textAlign: "center", fontSize: 10, color: p.muted }}>
          Powered by <a href="/" target="_blank" rel="noreferrer" style={{ color: p.muted }}>Convo</a>
        </p>
      </div>
    </div>
  );
}

// "WAT" for Lagos (browsers often say "GMT+1"); otherwise the browser's short name.
function zoneLabel(tz: string, iso: string) {
  if (tz === "Africa/Lagos") return "WAT";
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(iso)).find((x) => x.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}
