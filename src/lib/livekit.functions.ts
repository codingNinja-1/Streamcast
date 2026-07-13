import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { AccessToken } from "livekit-server-sdk";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

async function makeToken(opts: {
  identity: string;
  name: string;
  room: string;
  canPublish: boolean;
}) {
  const apiKey = process.env.LIVEKIT_API_KEY!;
  const apiSecret = process.env.LIVEKIT_API_SECRET!;
  const url = process.env.LIVEKIT_URL!;
  if (!apiKey || !apiSecret || !url) {
    throw new Error("LiveKit credentials not configured");
  }
  const at = new AccessToken(apiKey, apiSecret, {
    identity: opts.identity,
    name: opts.name,
    ttl: 60 * 60 * 4, // 4h
  });
  at.addGrant({
    room: opts.room,
    roomJoin: true,
    canPublish: opts.canPublish,
    canPublishData: true,
    canSubscribe: true,
  });
  return { url, token: await at.toJwt() };
}

function roomName(webinarId: string) {
  return `webinar_${webinarId}`;
}

export const getHostLiveKitToken = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ webinarId: z.string().uuid(), accessToken: z.string().min(1) }).parse,
  )
  .handler(async ({ data }) => {
    const SUPABASE_URL = process.env.SUPABASE_URL!;
    const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY!;
    const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: claims, error: claimsErr } = await supabase.auth.getClaims(data.accessToken);
    if (claimsErr || !claims?.claims?.sub) throw new Error("Unauthorized");
    const userId = claims.claims.sub;

    const { data: w, error } = await supabase
      .from("webinars")
      .select("id,title,host_id,livekit_room,live_started_at")
      .eq("id", data.webinarId)
      .single();
    if (error || !w) throw new Error("Webinar not found");
    if (w.host_id !== userId) throw new Error("Not the host");

    const room = w.livekit_room ?? roomName(w.id);
    if (!w.livekit_room) {
      await supabaseAdmin
        .from("webinars")
        .update({ livekit_room: room, status: "live" })
        .eq("id", w.id);
    } else {
      await supabaseAdmin
        .from("webinars")
        .update({ status: "live" })
        .eq("id", w.id);
    }
    // The chat panel filters messages by created_at >= live_started_at — without this,
    // real LiveKit broadcasts (non-Mux/YouTube) never set it, so chat always appears
    // empty even though messages are saving fine. Guarded so re-entering the studio
    // doesn't reset the clock.
    if (!w.live_started_at) {
      await supabaseAdmin
        .from("webinars")
        .update({ live_started_at: new Date().toISOString() })
        .eq("id", w.id)
        .is("live_started_at", null);
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .maybeSingle();

    const t = await makeToken({
      identity: `host_${userId}`,
      name: profile?.display_name ?? "Host",
      room,
      canPublish: true,
    });
    return { ...t, room };
  });

export const getAttendeeLiveKitToken = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ slug: z.string().min(1), joinToken: z.string().min(1) }).parse,
  )
  .handler(async ({ data }) => {
    const { data: w, error } = await supabaseAdmin
      .from("webinars")
      .select("id,title,status,livekit_room,slug")
      .eq("slug", data.slug)
      .maybeSingle();
    if (error || !w) throw new Error("Webinar not found");
    if (w.status === "draft") throw new Error("Webinar not available");

    const { data: reg } = await supabaseAdmin
      .from("registrations")
      .select("id,name,email")
      .eq("webinar_id", w.id)
      .eq("join_token", data.joinToken)
      .maybeSingle();
    if (!reg) throw new Error("Invalid join link");

    const room = w.livekit_room ?? roomName(w.id);

    // Mark attendance (idempotent best-effort)
    await supabaseAdmin
      .from("attendance")
      .insert({ registration_id: reg.id })
      .then(() => null, () => null);

    const t = await makeToken({
      identity: `att_${reg.id}`,
      name: reg.name ?? reg.email,
      room,
      canPublish: false,
    });
    return { ...t, room, title: w.title };
  });
