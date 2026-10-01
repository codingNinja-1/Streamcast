import { supabase } from "@/integrations/supabase/client";

// Ad tracking pixels (Meta, TikTok). Two independent owners can be active:
// a host's pixels on their webinar pages, and Convo's own on marketing pages.
// Events are always sent to explicit pixel IDs (never "all loaded pixels"), so
// one owner's events never leak into the other's ad account after an in-app
// navigation.

export type Pixels = { meta?: string | null; tiktok?: string | null };
export type PixelEvent = "PageView" | "Lead" | "ViewContent" | "InitiateCheckout" | "CompleteRegistration" | "Purchase";
type Params = { value?: number; currency?: string; content_name?: string };

// IDs go into script URLs, so only accept the documented shapes.
const META_ID = /^[0-9]{6,20}$/;
const TIKTOK_ID = /^[A-Z0-9]{10,40}$/;
export const isMetaPixelId = (v: string) => META_ID.test(v);
export const isTikTokPixelId = (v: string) => TIKTOK_ID.test(v);

const TIKTOK_EVENT: Record<Exclude<PixelEvent, "PageView">, string> = {
  Lead: "CompleteRegistration",
  ViewContent: "ViewContent",
  InitiateCheckout: "InitiateCheckout",
  CompleteRegistration: "CompleteRegistration",
  Purchase: "CompletePayment",
};

const initedMeta = new Set<string>();
const initedTikTok = new Set<string>();

function loadScript(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

function ensureMeta(id: string) {
  const w = window as any;
  if (!w.fbq) {
    // Meta's standard queueing stub; fbevents.js drains it once loaded.
    const fbq: any = function (...args: unknown[]) {
      fbq.callMethod ? fbq.callMethod(...args) : fbq.queue.push(args);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    w.fbq = fbq;
    w._fbq = fbq;
    loadScript("https://connect.facebook.net/en_US/fbevents.js");
  }
  if (!initedMeta.has(id)) {
    w.fbq("init", id);
    initedMeta.add(id);
  }
}

function ensureTikTok(id: string) {
  const w = window as any;
  if (!w.ttq) {
    // TikTok's standard queueing stub.
    w.TiktokAnalyticsObject = "ttq";
    const ttq: any = (w.ttq = []);
    ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];
    ttq.setAndDefer = (t: any, e: string) => {
      t[e] = (...args: unknown[]) => t.push([e, ...args]);
    };
    for (const m of ttq.methods) ttq.setAndDefer(ttq, m);
    ttq.instance = (pid: string) => {
      const inst = ttq._i[pid] || [];
      for (const m of ttq.methods) ttq.setAndDefer(inst, m);
      return inst;
    };
    ttq._i = {};
    ttq._t = {};
    ttq._o = {};
    ttq.load = (pid: string) => {
      const base = "https://analytics.tiktok.com/i18n/pixel/events.js";
      ttq._i[pid] = [];
      ttq._i[pid]._u = base;
      ttq._t[pid] = +new Date();
      ttq._o[pid] = {};
      loadScript(`${base}?sdkid=${pid}&lib=ttq`);
    };
  }
  if (!initedTikTok.has(id)) {
    w.ttq.load(id);
    initedTikTok.add(id);
  }
}

// Sends one event to exactly the given pixels, loading them on first use.
export function trackPixels(pixels: Pixels, event: PixelEvent, params?: Params) {
  if (typeof window === "undefined") return;
  try {
    const meta = pixels.meta?.trim();
    if (meta && isMetaPixelId(meta)) {
      ensureMeta(meta);
      (window as any).fbq("trackSingle", meta, event, params ?? {});
    }
    const tiktok = pixels.tiktok?.trim();
    if (tiktok && isTikTokPixelId(tiktok)) {
      ensureTikTok(tiktok);
      const inst = (window as any).ttq.instance(tiktok);
      if (event === "PageView") inst.page();
      else inst.track(TIKTOK_EVENT[event], params ?? {});
    }
  } catch (err) {
    // Tracking must never break registration or playback.
    console.warn("[pixels]", err);
  }
}

// A webinar's pixels, fetched once per slug. The RPC only returns them while
// the host is on Pro.
const bySlug = new Map<string, Promise<Pixels>>();
export function getWebinarPixels(slug: string): Promise<Pixels> {
  let p = bySlug.get(slug);
  if (!p) {
    p = (async () => {
      const { data } = await supabase.rpc("get_webinar_pixels" as any, { _slug: slug });
      const row = (Array.isArray(data) ? data[0] : data) as { meta_pixel_id?: string | null; tiktok_pixel_id?: string | null } | null;
      return { meta: row?.meta_pixel_id ?? null, tiktok: row?.tiktok_pixel_id ?? null };
    })().catch(() => ({}) as Pixels);
    bySlug.set(slug, p);
  }
  return p;
}

// Fire an event on the host's pixels for this webinar (no-op if none are set).
export function trackWebinarEvent(slug: string, event: PixelEvent, params?: Params) {
  if (typeof window === "undefined") return;
  void getWebinarPixels(slug).then((p) => {
    if (p.meta || p.tiktok) trackPixels(p, event, params);
  });
}
