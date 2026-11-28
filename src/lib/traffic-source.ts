import { supabase } from "@/integrations/supabase/client";

// Where a registrant came from. Captured when they first land on a webinar's
// registration page or embed form, and saved on their registration.

export type TrafficSource = { source: string; medium: string | null; campaign: string | null; content: string | null; link?: string | null };

// A saved tracked link's code (?l=...), which can carry its own email sequence.
const linkCode = (q: URLSearchParams) => { const v = (q.get("l") || "").trim().toLowerCase(); return /^[a-z0-9]{6,16}$/.test(v) ? v : null; };

// Friendly names for the tags and sites hosts actually use.
const NAMES: Record<string, string> = {
  facebook: "Facebook", fb: "Facebook", meta: "Facebook",
  instagram: "Instagram", ig: "Instagram",
  tiktok: "TikTok", tt: "TikTok",
  whatsapp: "WhatsApp", wa: "WhatsApp",
  twitter: "X", x: "X",
  youtube: "YouTube", yt: "YouTube",
  google: "Google", telegram: "Telegram", linkedin: "LinkedIn",
  email: "Email", newsletter: "Email",
};
const HOSTS: [RegExp, string][] = [
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$|(^|\.)fb\.me$/, "Facebook"],
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, "WhatsApp"],
  [/^t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, "X"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "YouTube"],
  [/(^|\.)google\.[a-z.]+$/, "Google"],
  [/^t\.me$|(^|\.)telegram\.org$/, "Telegram"],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, "LinkedIn"],
];
const clean = (v: string | null, max: number) => (v ? v.trim().slice(0, max) || null : null);

function detect(): TrafficSource {
  const q = new URLSearchParams(window.location.search);
  return { ...detectSource(q), link: linkCode(q) };
}

function detectSource(q: URLSearchParams): TrafficSource {
  const medium = clean(q.get("utm_medium"), 80);
  const campaign = clean(q.get("utm_campaign"), 120);
  const content = clean(q.get("utm_content"), 120);

  // 1. An explicit tag on the link wins.
  const tagged = clean(q.get("utm_source"), 80);
  if (tagged) return { source: NAMES[tagged.toLowerCase()] ?? tagged, medium, campaign, content };

  // 2. Click IDs that ad platforms add to links by themselves.
  if (q.get("fbclid")) return { source: "Facebook / Instagram", medium: medium ?? "social", campaign, content };
  if (q.get("ttclid")) return { source: "TikTok", medium: medium ?? "paid", campaign, content };
  if (q.get("gclid")) return { source: "Google", medium: medium ?? "paid", campaign, content };

  // 3. The site they came from. Inside an embed, that's the host's own page.
  const embedded = window.self !== window.top;
  let host = "";
  try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch { /* malformed referrer */ }
  if (host && host !== window.location.hostname) {
    const known = HOSTS.find(([re]) => re.test(host));
    return { source: known ? known[1] : host, medium: medium ?? (embedded ? "embed" : "referral"), campaign, content };
  }
  return { source: "Direct", medium, campaign, content };
}

const key = (slug: string) => `convo-src:${slug}`;

// Remember how they arrived (first touch per webinar, for this browser tab).
export function captureSource(slug: string) {
  if (typeof window === "undefined") return;
  try {
    if (!sessionStorage.getItem(key(slug))) sessionStorage.setItem(key(slug), JSON.stringify(detect()));
  } catch { /* storage blocked: saveSource falls back to detecting again */ }
}

// Attach the remembered source to a registration that was just created.
// Best-effort: tracking must never get in the way of registering.
export async function saveSource(slug: string, joinToken: string) {
  if (typeof window === "undefined") return;
  try {
    let src: TrafficSource | null = null;
    try { const raw = sessionStorage.getItem(key(slug)); src = raw ? (JSON.parse(raw) as TrafficSource) : null; } catch { /* ignore */ }
    src ??= detect();
    await supabase.rpc("set_registration_source" as any, {
      _join_token: joinToken, _source: src.source, _medium: src.medium, _campaign: src.campaign, _content: src.content,
    });
    const link = src.link ?? linkCode(new URLSearchParams(window.location.search));
    if (link) await supabase.rpc("apply_tracked_link" as any, { _join_token: joinToken, _code: link });
  } catch (err) {
    console.warn("[traffic-source]", err);
  }
}

// Build a tagged registration link for a place the host plans to share it.
export function taggedLink(baseUrl: string, source: string, medium: string, campaign: string, code?: string) {
  const u = new URL(baseUrl);
  u.searchParams.set("utm_source", source);
  if (medium) u.searchParams.set("utm_medium", medium);
  const c = campaign.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (c) u.searchParams.set("utm_campaign", c);
  if (code) u.searchParams.set("l", code);
  return u.toString();
}
