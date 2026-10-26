import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import Mux from "@mux/mux-node";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isAdminUser } from "@/lib/admin-check.server";
import type { Database } from "@/integrations/supabase/types";

const db = supabaseAdmin as any;

function getMux() {
  const tokenId = process.env.MUX_TOKEN_ID!;
  const tokenSecret = process.env.MUX_TOKEN_SECRET!;
  if (!tokenId || !tokenSecret) throw new Error("Mux credentials not configured");
  return new Mux({ tokenId, tokenSecret });
}

async function assertHost(webinarId: string, accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub;

  const { data: w } = await supabaseAdmin
    .from("webinars")
    .select("id,host_id")
    .eq("id", webinarId)
    .single();
  if (!w) throw new Error("Webinar not found");
  if (w.host_id !== userId && !(await isAdminUser(userId))) throw new Error("Not the host");
  return w;
}

// ---------------------------------------------------------------------------
// Create a recording row when the host starts recording in the browser.
// Returns the recording ID so the client can reference it later.
// ---------------------------------------------------------------------------
export const createRecordingEntry = createServerFn({ method: "POST" })
  .inputValidator(z.object({ webinarId: z.string().uuid(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertHost(data.webinarId, data.accessToken);
    const { data: rec, error } = await db
      .from("recordings")
      .insert({ webinar_id: data.webinarId, egress_id: `browser_${Date.now()}`, started_at: new Date().toISOString() })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { recordingId: rec.id as string };
  });

// ---------------------------------------------------------------------------
// Called after the browser has uploaded the recorded file to Supabase Storage.
// Submits the file to Mux for VOD processing.
// ---------------------------------------------------------------------------
export const finalizeRecording = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      recordingId: z.string().uuid(),
      webinarId: z.string().uuid(),
      filePath: z.string().min(1),
      accessToken: z.string().min(1),
    }).parse,
  )
  .handler(async ({ data }) => {
    await assertHost(data.webinarId, data.accessToken);

    // Confirm the recording actually belongs to this (host-owned) webinar —
    // otherwise a host could finalize/overwrite another webinar's recording.
    const { data: rec } = await db
      .from("recordings")
      .select("id")
      .eq("id", data.recordingId)
      .eq("webinar_id", data.webinarId)
      .maybeSingle();
    if (!rec) throw new Error("Recording not found for this webinar");

    // Use Supabase's own getPublicUrl to get the correct public URL for Mux to fetch
    const bucket = process.env.SUPABASE_S3_BUCKET || "Recordings";
    const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(data.filePath);
    const publicUrl = urlData.publicUrl;

    // Always save file_path first so retry is possible even if Mux call fails.
    // Clear mux_asset_id so polling doesn't pick up a stale failed asset.
    await db.from("recordings").update({
      file_path: data.filePath,
      stopped_at: new Date().toISOString(),
      egress_status: "complete",
      processing_error: null,
      mux_asset_id: null,
      mux_playback_id: null,
    }).eq("id", data.recordingId).eq("webinar_id", data.webinarId);

    // Submit to Mux as a regular VOD asset
    const mux = getMux();
    try {
      const asset = await mux.video.assets.create({
        input: [{ url: publicUrl }],
        playback_policy: ["public"],
        mp4_support: "capped-1080p",
      } as any);
      await db.from("recordings").update({ mux_asset_id: asset.id }).eq("id", data.recordingId).eq("webinar_id", data.webinarId);
      return { ok: true, muxAssetId: asset.id };
    } catch (e: any) {
      await db.from("recordings").update({ processing_error: `Mux error: ${e.message}` }).eq("id", data.recordingId).eq("webinar_id", data.webinarId);
      throw new Error(`Mux error: ${e.message}`);
    }
  });

// ---------------------------------------------------------------------------
// Poll recording status — for recordings submitted to Mux, check if ready.
// ---------------------------------------------------------------------------
export const getRecordings = createServerFn({ method: "POST" })
  .inputValidator(z.object({ webinarId: z.string().uuid(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertHost(data.webinarId, data.accessToken);

    const { data: recs } = await db
      .from("recordings")
      .select("id,file_path,mux_asset_id,mux_playback_id,started_at,stopped_at,duration_seconds,label,processing_error,egress_status")
      .eq("webinar_id", data.webinarId)
      .order("started_at", { ascending: false });

    const mux = getMux();
    const updated = await Promise.all(
      ((recs ?? []) as any[]).map(async (rec) => {
        if (rec.mux_playback_id) return rec;
        if (!rec.mux_asset_id) return rec;

        try {
          const asset = await mux.video.assets.retrieve(rec.mux_asset_id);
          if (asset.status === "errored") {
            const muxErr = (asset as any).errors?.messages?.join("; ") || "unknown";
            const msg = `Mux error: ${muxErr}`;
            await db.from("recordings").update({ processing_error: msg }).eq("id", rec.id);
            return { ...rec, processing_error: msg };
          }
          if (asset.status !== "ready") return rec;

          const playbackId = asset.playback_ids?.find((p) => p.policy === "public")?.id ?? null;
          const duration = asset.duration ? Math.round(asset.duration) : null;
          await db.from("recordings").update({ mux_playback_id: playbackId, duration_seconds: duration }).eq("id", rec.id);
          return { ...rec, mux_playback_id: playbackId, duration_seconds: duration };
        } catch (_) {
          return rec;
        }
      }),
    );

    return updated;
  });

// ---------------------------------------------------------------------------
// Promote a recording to the webinar's replay (sets mux_playback_id + is_automated).
// ---------------------------------------------------------------------------
export const promoteRecordingToReplay = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ webinarId: z.string().uuid(), recordingId: z.string().uuid(), accessToken: z.string().min(1) }).parse,
  )
  .handler(async ({ data }) => {
    await assertHost(data.webinarId, data.accessToken);

    const { data: rec } = await db
      .from("recordings")
      .select("mux_playback_id,mux_asset_id,duration_seconds")
      .eq("id", data.recordingId)
      .eq("webinar_id", data.webinarId)
      .single();

    if (!rec?.mux_playback_id) throw new Error("Recording not ready yet — Mux is still processing");

    await supabaseAdmin
      .from("webinars")
      .update({
        mux_playback_id: rec.mux_playback_id,
        mux_asset_id: rec.mux_asset_id,
        is_automated: true,
        youtube_url: null,
        ...(rec.duration_seconds ? { duration_min: Math.ceil(rec.duration_seconds / 60) } : {}),
      } as any)
      .eq("id", data.webinarId);

    return { ok: true, playbackId: rec.mux_playback_id };
  });
