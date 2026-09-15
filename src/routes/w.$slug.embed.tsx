import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

type Webinar = {
  id: string;
  title: string;
  slug: string;
  scheduled_at: string;
  duration_min: number;
  is_automated: boolean;
  timezone: string;
};
type Occurrence = { id: string; starts_at: string };

// Customization comes from the iframe URL's query string, so hosts can style the
// embed to match their sales page without any stored config.
// Query params drive the styling. The router coerces bare values (e.g. `1` →
// number), so coerce back to strings and .catch() any surprise to undefined so
// a stray param can never 500 the embed.
const search = z.object({
  accent: z.coerce.string().optional().catch(undefined),   // hex, with or without leading #
  theme: z.enum(["light", "dark"]).optional().catch(undefined),
  btn: z.coerce.string().max(40).optional().catch(undefined),
  headline: z.coerce.string().max(120).optional().catch(undefined),
  phone: z.coerce.string().optional().catch(undefined),    // "1" shows a phone field
});

export const Route = createFileRoute("/w/$slug/embed")({
  validateSearch: search,
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("webinars")
      .select("id,title,slug,scheduled_at,duration_min,is_automated,timezone")
      .eq("slug", params.slug)
      .neq("status", "draft")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    return { webinar: data as Webinar };
  },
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
  const { webinar } = Route.useLoaderData();
  const { accent, theme = "light", btn, headline, phone } = Route.useSearch();

  const p = theme === "dark"
    ? { bg: "#141d33", text: "#f1f5f9", muted: "#94a3b8", border: "#2b3958", inputBg: "#0f1729", inputBorder: "#334155", box: "#0f1729" }
    : { bg: "#ffffff", text: "#0f172a", muted: "#64748b", border: "#e5e7eb", inputBg: "#ffffff", inputBorder: "#cbd5e1", box: "#f8fafc" };
  const brand = sanitizeHex(accent, "#3b82f6");
  const buttonLabel = btn?.trim() || "Register for free";
  const showPhone = phone === "1";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNum, setPhoneNum] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string } | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [selectedOcc, setSelectedOcc] = useState<string | null>(null);

  useEffect(() => {
    if (!webinar.is_automated) return;
    (async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id,starts_at")
        .eq("webinar_id", webinar.id)
        .gt("starts_at", new Date().toISOString())
        .order("starts_at", { ascending: true })
        .limit(20);
      const list = (data as Occurrence[]) ?? [];
      setOccurrences(list);
      if (list.length > 0) setSelectedOcc(list[0].id);
    })();
  }, [webinar.id, webinar.is_automated]);

  function fmt(iso: string) {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      timeZone: webinar.timezone || undefined,
    }).format(new Date(iso));
  }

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
  const diff = Math.max(0, targetTime - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  const showCountdown = diff > 0 && diff < 7 * 24 * 3600 * 1000;

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (webinar.is_automated && !selectedOcc) return toast.error("Please pick a session.");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("register_for_webinar", {
        _webinar_id: webinar.id,
        _email: email,
        _name: name || undefined,
        _phone: showPhone ? (phoneNum.trim() || undefined) : undefined,
        _occurrence_id: webinar.is_automated ? selectedOcc : undefined,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.join_token) throw new Error("Registration failed");
      setDone({ token: row.join_token });
      window.parent?.postMessage(
        { type: "webinar:registered", slug: webinar.slug, token: row.join_token },
        "*",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not register");
    } finally {
      setBusy(false);
    }
  }

  const joinUrl = done ? `${window.location.origin}/w/${webinar.slug}/live?t=${done.token}` : "";

  const inputStyle: React.CSSProperties = {
    width: "100%", height: 38, borderRadius: 8, padding: "0 10px", fontSize: 14,
    background: p.inputBg, color: p.text, border: `1px solid ${p.inputBorder}`, outline: "none",
  };
  const labelStyle: React.CSSProperties = { fontSize: 12, fontWeight: 500, color: p.muted, display: "block", marginBottom: 4 };

  return (
    <div style={{ background: "transparent", padding: 12, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
      <div style={{ width: "100%", borderRadius: 16, border: `1px solid ${p.border}`, background: p.bg, padding: 20, boxSizing: "border-box" }}>
        {headline?.trim() && (
          <div style={{ marginBottom: 4, fontSize: 17, fontWeight: 700, color: p.text }}>{headline.trim()}</div>
        )}

        {showCountdown && (
          <div style={{ marginTop: 8, display: "flex", gap: 6 }}>
            {[{ v: days, l: "d" }, { v: hours, l: "h" }, { v: mins, l: "m" }, { v: secs, l: "s" }].map(({ v, l }) => (
              <div key={l} style={{ flex: 1, display: "flex", alignItems: "baseline", justifyContent: "center", gap: 2, borderRadius: 6, border: `1px solid ${p.border}`, background: p.box, padding: "6px 0" }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: p.text }}>{String(v).padStart(2, "0")}</span>
                <span style={{ fontSize: 10, color: p.muted }}>{l}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ margin: "12px 0", height: 1, background: p.border }} />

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
        ) : (
          <form onSubmit={register} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {webinar.is_automated && (
              <div>
                <label style={labelStyle}>Pick a session</label>
                {occurrences.length === 0 ? (
                  <p style={{ fontSize: 12, color: p.muted }}>No upcoming sessions yet.</p>
                ) : (
                  <select style={inputStyle} value={selectedOcc ?? ""} onChange={(e) => setSelectedOcc(e.target.value)}>
                    {occurrences.map((o) => <option key={o.id} value={o.id}>{fmt(o.starts_at)}</option>)}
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
                <label style={labelStyle} htmlFor="em-phone">Phone / WhatsApp</label>
                <input id="em-phone" type="tel" style={inputStyle} value={phoneNum} onChange={(e) => setPhoneNum(e.target.value)} placeholder="e.g. 0803 123 4567" />
              </div>
            )}
            <button type="submit" disabled={busy || (webinar.is_automated && occurrences.length === 0)}
              style={{ height: 42, width: "100%", borderRadius: 8, border: "none", background: brand, color: "#fff", fontSize: 15, fontWeight: 600, cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}>
              {busy ? "Registering…" : buttonLabel}
            </button>
          </form>
        )}

        <p style={{ marginTop: 12, textAlign: "center", fontSize: 10, color: p.muted }}>
          Powered by <a href={window.location.origin} target="_blank" rel="noreferrer" style={{ color: p.muted }}>Convo</a>
        </p>
      </div>
    </div>
  );
}
