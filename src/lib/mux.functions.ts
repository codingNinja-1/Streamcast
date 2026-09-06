import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import Mux from "@mux/mux-node";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

function getMux() {
  const tokenId = process.env.MUX_TOKEN_ID;
  const tokenSecret = process.env.MUX_TOKEN_SECRET;
  if (!tokenId || !tokenSecret) throw new Error("Mux credentials not configured");
  return new Mux({ tokenId, tokenSecret });
}

// Any signed-in host may upload/inspect Mux assets (uploads happen before a
// webinar row exists, so host-ownership can't be checked at that point — an
// authenticated caller is the correct boundary here).
async function requireUser(accessToken: string): Promise<string> {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  return claims.claims.sub as string;
}

export const createMuxUpload = createServerFn({ method: "POST" })
  .inputValidator(z.object({ corsOrigin: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await requireUser(data.accessToken);
    const mux = getMux();
    const upload = await mux.video.uploads.create({
      cors_origin: data.corsOrigin,
      new_asset_settings: {
        playback_policy: ["public"],
        mp4_support: "capped-1080p",
        // Auto-generate an English caption track via ASR — used as the transcript
        // source for AI chat generation instead of requiring a manually pasted script.
        // Generation happens after ingest, so the track is "preparing" when the asset
        // itself is already "ready" — see getMuxTranscript for polling.
        inputs: [{ generated_subtitles: [{ language_code: "en", name: "English (generated)" }] }],
      },
    });
    return { uploadId: upload.id, uploadUrl: upload.url };
  });

export const getMuxUploadStatus = createServerFn({ method: "POST" })
  .inputValidator(z.object({ uploadId: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await requireUser(data.accessToken);
    const mux = getMux();
    const upload = await mux.video.uploads.retrieve(data.uploadId);

    if (!upload.asset_id) {
      return { status: upload.status, assetId: null, playbackId: null, assetStatus: null, durationSeconds: null };
    }

    const asset = await mux.video.assets.retrieve(upload.asset_id);
    const playbackId = asset.playback_ids?.find((p) => p.policy === "public")?.id ?? null;

    return {
      status: upload.status,
      assetId: upload.asset_id,
      playbackId,
      assetStatus: asset.status,
      durationSeconds: asset.duration ?? null,
    };
  });

export const getMuxVideoDuration = createServerFn({ method: "POST" })
  .inputValidator(z.object({ assetId: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await requireUser(data.accessToken);
    const mux = getMux();
    const asset = await mux.video.assets.retrieve(data.assetId);
    return { durationSeconds: asset.duration ?? null };
  });

export const deleteMuxAsset = createServerFn({ method: "POST" })
  .inputValidator(z.object({ assetId: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await requireUser(data.accessToken);

    // If the asset is already attached to a webinar or recording, only its
    // host may delete it. An orphan asset (a just-uploaded file being removed
    // mid-creation, not yet attached to anything) is deletable by any signed-in
    // user — they could only have obtained the id by uploading it themselves.
    const { data: ownerWebinar } = await supabaseAdmin
      .from("webinars")
      .select("host_id")
      .eq("mux_asset_id" as any, data.assetId)
      .maybeSingle();
    let ownerHostId = (ownerWebinar as { host_id: string } | null)?.host_id ?? null;
    if (!ownerHostId) {
      const { data: rec } = await supabaseAdmin
        .from("recordings" as any)
        .select("webinar_id, webinars(host_id)")
        .eq("mux_asset_id", data.assetId)
        .maybeSingle();
      ownerHostId = (rec as any)?.webinars?.host_id ?? null;
    }
    if (ownerHostId && ownerHostId !== userId) throw new Error("Not the host");

    const mux = getMux();
    await mux.video.assets.delete(data.assetId);
  });

export type TranscriptCue = { start: number; end: number; text: string };

function parseVtt(vtt: string): TranscriptCue[] {
  const toSeconds = (ts: string) => {
    const parts = ts.trim().split(":");
    let h = 0, m = 0, s = 0;
    if (parts.length === 3) { h = Number(parts[0]); m = Number(parts[1]); s = Number(parts[2]); }
    else { m = Number(parts[0]); s = Number(parts[1]); }
    return h * 3600 + m * 60 + s;
  };
  const blocks = vtt.replace(/\r/g, "").split("\n\n").map((b) => b.trim()).filter(Boolean);
  const cues: TranscriptCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx === -1) continue;
    const [startStr, endStr] = lines[timingIdx].split("-->").map((s) => s.trim().split(" ")[0]);
    const text = lines.slice(timingIdx + 1).join(" ").trim();
    if (!text) continue;
    cues.push({ start: toSeconds(startStr), end: toSeconds(endStr), text });
  }
  return cues;
}

export const getMuxTranscript = createServerFn({ method: "POST" })
  .inputValidator(z.object({ assetId: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await requireUser(data.accessToken);
    const mux = getMux();
    const asset = await mux.video.assets.retrieve(data.assetId);
    const playbackId = asset.playback_ids?.find((p) => p.policy === "public")?.id;
    const track = asset.tracks?.find((t) => t.type === "text" && t.text_source === "generated_vod");

    if (!track) return { ready: false as const, errored: false };
    if (track.status === "errored") return { ready: false as const, errored: true };
    if (track.status !== "ready" || !playbackId || !track.id) return { ready: false as const, errored: false };

    const res = await fetch(`https://stream.mux.com/${playbackId}/text/${track.id}.vtt`);
    if (!res.ok) return { ready: false as const, errored: true };
    const vtt = await res.text();
    const cues = parseVtt(vtt);
    return { ready: true as const, errored: false, cues, plainText: cues.map((c) => c.text).join(" ") };
  });
