import { formatScheduled } from "@/components/webinar-status";
import { parseYouTubeId } from "@/lib/youtube";

// Display helpers shared by the dashboard and the webinar page.

// "EVERY NIGHT · 8:00 PM WAT", "DAILY · 4 SHOWINGS · WAT", "WEEKLY · SUN 8:00 PM WAT"
export function scheduleLine(w: any) {
  const tz: string = w.timezone || "Africa/Lagos";
  const zone = tz === "Africa/Lagos" ? "WAT" : (new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz);
  const t12 = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  if (!w.is_automated) return w.scheduled_at ? formatScheduled(w.scheduled_at).toUpperCase() : "NOT SCHEDULED";
  const r = w.recurrence ?? {};
  if (r.type === "jit") return "STARTS EVERY 5 MIN";
  if ((r.type === "daily" || r.type === "multi") && Array.isArray(r.times)) {
    if (r.times.length === 1) {
      const h = Number(String(r.times[0]).split(":")[0]);
      return `${h >= 17 ? "EVERY NIGHT" : "EVERY DAY"} · ${t12(r.times[0])} ${zone}`;
    }
    return `DAILY · ${r.times.length} SHOWINGS · ${zone}`;
  }
  if (r.type === "weekly" && Array.isArray(r.slots)) {
    const days = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const first = r.slots.slice(0, 2).map((s: any) => `${days[s.dow]} ${t12(s.time)}`).join(", ");
    return `WEEKLY · ${first}${r.slots.length > 2 ? ` +${r.slots.length - 2}` : ""} ${zone}`;
  }
  return "AUTOMATED";
}

// The host's price line, with ₦ added when it starts with a bare amount:
// "30000" -> "₦30,000", "30,000 · one-time" -> "₦30,000 · one-time", "30k" -> "₦30k".
// Anything already carrying a currency ("$49", "NGN 30,000") is left alone.
export function priceLine(note: string) {
  const s = note.trim();
  if (/[₦$£€]|\b(NGN|USD|GBP|EUR|KES|GHS|ZAR)\b/i.test(s)) return s;
  const m = s.match(/^(\d[\d,]*(?:\.\d+)?)(k|m)?\b(.*)$/i);
  if (!m) return s;
  const n = Number(m[1].replace(/,/g, ""));
  const amount = m[2] ? `${m[1]}${m[2].toLowerCase()}` : n.toLocaleString("en-NG", { minimumFractionDigits: m[1].includes(".") ? 2 : 0, maximumFractionDigits: 2 });
  return `₦${amount}${m[3]}`;
}

// The webinar's video frame (Mux or YouTube), or its cover image.
export function thumbnailUrl(w: any): string | null {
  if (w.mux_playback_id) return `https://image.mux.com/${w.mux_playback_id}/thumbnail.jpg?width=640&time=15`;
  const yt = w.youtube_url ? parseYouTubeId(w.youtube_url) : null;
  if (yt) return `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`;
  return w.cover_url ?? null;
}
