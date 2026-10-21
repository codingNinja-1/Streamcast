import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseYouTubeId } from "@/lib/youtube";

function isoToSeconds(iso: string): number {
  const m = iso.match(/^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
}

// Official YouTube Data API v3 — reliable from any server (unlike scraping the
// watch page, which YouTube blocks from datacenter IPs like Vercel's). Free:
// 10,000 units/day, this call costs 1. Needs YOUTUBE_API_KEY.
async function fromDataApi(id: string): Promise<number | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  try {
    const r = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${id}&key=${key}`,
    );
    if (!r.ok) return null;
    const j = (await r.json()) as any;
    const iso = j?.items?.[0]?.contentDetails?.duration as string | undefined;
    if (!iso) return null;
    const s = isoToSeconds(iso);
    return s > 0 ? s : null;
  } catch {
    return null;
  }
}

// Fallback: scrape the watch page. Works from residential IPs / local dev, but
// NOT from Vercel (YouTube serves a stripped, login-gated page to datacenters).
// Kept only as a best-effort secondary path.
async function fromWatchPage(id: string): Promise<number | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/watch?v=${id}&hl=en&gl=US&bpctr=9999999999&has_verified=1`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
          "Cookie": "CONSENT=YES+cb.20210328-17-p0.en+FX+000; SOCS=CAI",
        },
      },
    );
    if (!res.ok) return null;
    const html = await res.text();
    let m = html.match(/"lengthSeconds":"(\d+)"/);
    if (m) return parseInt(m[1], 10);
    m = html.match(/"approxDurationMs":"(\d+)"/);
    if (m) return Math.round(parseInt(m[1], 10) / 1000);
    return null;
  } catch {
    return null;
  }
}

// Signed-in hosts only, so nobody can burn the YouTube API quota from outside.
export const fetchYouTubeDuration = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ url: z.string().min(1).max(500), accessToken: z.string().min(1) }).parse(data))
  .handler(async ({ data }): Promise<{ seconds: number | null }> => {
    const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: claims, error } = await supabase.auth.getClaims(data.accessToken);
    if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
    const id = parseYouTubeId(data.url);
    if (!id) return { seconds: null };
    const seconds = (await fromDataApi(id)) ?? (await fromWatchPage(id));
    return { seconds: seconds && seconds > 0 ? seconds : null };
  });
