import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import Mux from "@mux/mux-node";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isAdminUser } from "@/lib/admin-check.server";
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
  .inputValidator(z.object({ corsOrigin: z.string(), accessToken: z.string().min(1), webinarId: z.string().uuid().optional() }).parse)
  .handler(async ({ data }) => {
    const userId = await requireUser(data.accessToken);
    if (data.webinarId) await assertWebinarHost(data.webinarId, userId);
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
    // Replacing an existing webinar's video: record the upload so the tick
    // attaches it even if the uploader leaves before Mux finishes.
    if (data.webinarId) {
      const { error } = await supabaseAdmin
        .from("webinars")
        .update({ mux_pending_upload_id: upload.id } as any)
        .eq("id", data.webinarId);
      if (error) console.error("[mux] record pending upload", error.message);
    }
    return { uploadId: upload.id, uploadUrl: upload.url };
  });

async function assertWebinarHost(webinarId: string, userId: string) {
  const { data: w } = await supabaseAdmin.from("webinars").select("host_id").eq("id", webinarId).maybeSingle();
  if (!w || ((w as { host_id: string }).host_id !== userId && !(await isAdminUser(userId)))) throw new Error("Not the host");
}

// Cron task (called from /tick): attach videos whose upload was started from a
// webinar's Room tab once Mux has finished them. The browser normally does
// this itself; this covers an uploader who left the page while it processed.
// A new video gets a fresh transcript (cleared here, harvested next tick).
export async function runPendingVideoUploads() {
  const { data: rows, error } = await supabaseAdmin
    .from("webinars")
    .select("id,mux_asset_id,mux_pending_upload_id")
    .not("mux_pending_upload_id" as any, "is", null)
    .limit(5);
  if (error) {
    // Migration not applied yet: nothing to do.
    if (/mux_pending_upload_id/.test(error.message)) return { ok: true, skipped: "migration not applied" };
    throw new Error(error.message);
  }
  const list = (rows ?? []) as unknown as { id: string; mux_asset_id: string | null; mux_pending_upload_id: string }[];
  const mux = getMux();
  let attached = 0;
  await Promise.all(
    list.map(async (w) => {
      // Only touch the row if no newer upload has started since.
      const update = (patch: Record<string, unknown>) =>
        supabaseAdmin.from("webinars").update({ ...patch, mux_pending_upload_id: null } as any)
          .eq("id", w.id).eq("mux_pending_upload_id" as any, w.mux_pending_upload_id);
      try {
        const upload = await mux.video.uploads.retrieve(w.mux_pending_upload_id);
        if (upload.status === "errored" || upload.status === "cancelled" || upload.status === "timed_out") {
          await update({});
          return;
        }
        if (!upload.asset_id) return; // still uploading
        if (upload.asset_id === w.mux_asset_id) {
          await update({}); // the browser already attached it
          return;
        }
        const asset = await mux.video.assets.retrieve(upload.asset_id);
        if (asset.status === "errored") {
          await update({});
          return;
        }
        const playbackId = asset.playback_ids?.find((p) => p.policy === "public")?.id;
        if (asset.status !== "ready" || !playbackId) return;
        await update({ mux_asset_id: asset.id, mux_playback_id: playbackId, transcript_cues: null, transcript_status: null });
        attached++;
      } catch { /* retry next tick */ }
    }),
  );
  return { ok: true, checked: list.length, attached };
}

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
    const userId = await requireUser(data.accessToken);
    await assertAssetAccess(data.assetId, userId);
    const mux = getMux();
    const asset = await mux.video.assets.retrieve(data.assetId);
    return { durationSeconds: asset.duration ?? null };
  });

export const deleteMuxAsset = createServerFn({ method: "POST" })
  .inputValidator(z.object({ assetId: z.string(), accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await requireUser(data.accessToken);
    await assertAssetAccess(data.assetId, userId);
    const mux = getMux();
    await mux.video.assets.delete(data.assetId);
  });

// An asset attached to webinars or recordings belongs to their hosts; only
// they may use it. An orphan asset (a just-uploaded file not attached to
// anything yet) is open to any signed-in user — they could only have its id
// by uploading it themselves.
async function assertAssetAccess(assetId: string, userId: string) {
  const [{ data: webinars }, { data: recordings }] = await Promise.all([
    supabaseAdmin.from("webinars").select("host_id").eq("mux_asset_id" as any, assetId),
    supabaseAdmin.from("recordings" as any).select("webinars(host_id)").eq("mux_asset_id", assetId),
  ]);
  const owners = [
    ...((webinars ?? []) as { host_id: string }[]).map((w) => w.host_id),
    ...((recordings ?? []) as any[]).map((r) => r?.webinars?.host_id as string | undefined),
  ].filter(Boolean);
  if (owners.some((o) => o !== userId) && !(await isAdminUser(userId))) throw new Error("Not the host");
}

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

// Fetch the generated transcript for an asset from Mux (VTT → cues) or report
// its state. Shared by on-demand retrieval and the background harvester.
async function fetchAssetTranscript(
  assetId: string,
): Promise<{ state: "ready"; cues: TranscriptCue[] } | { state: "preparing" } | { state: "errored" }> {
  const mux = getMux();
  const asset = await mux.video.assets.retrieve(assetId);
  const playbackId = asset.playback_ids?.find((p) => p.policy === "public")?.id;
  const track = asset.tracks?.find((t) => t.type === "text" && t.text_source === "generated_vod");
  if (!track) return { state: "preparing" };
  if (track.status === "errored") return { state: "errored" };
  if (track.status !== "ready" || !playbackId || !track.id) return { state: "preparing" };
  const res = await fetch(`https://stream.mux.com/${playbackId}/text/${track.id}.vtt`);
  if (!res.ok) return { state: "errored" };
  return { state: "ready", cues: parseVtt(await res.text()) };
}

// Background harvester: for a few webinars whose transcript isn't cached yet,
// pull it from Mux the moment it's ready and store it on the row. Called from
// the /tick cron so transcripts (which Mux starts generating at upload) are
// cached and instant by the time a host opens AI chat. Bounded per run.
export async function runTranscriptHarvest() {
  const { data: rows } = await supabaseAdmin
    .from("webinars")
    .select("id,mux_asset_id,transcript_status")
    .not("mux_asset_id", "is", null)
    .or("transcript_status.is.null,transcript_status.eq.preparing")
    .limit(3);
  const list = (rows ?? []) as { id: string; mux_asset_id: string; transcript_status: string | null }[];
  let cached = 0;
  await Promise.all(
    list.map(async (w) => {
      try {
        const r = await fetchAssetTranscript(w.mux_asset_id);
        if (r.state === "ready") {
          // Guarded by asset so a video replaced meanwhile doesn't get this one's transcript.
          await supabaseAdmin.from("webinars").update({ transcript_cues: r.cues, transcript_status: "ready" } as any).eq("id", w.id).eq("mux_asset_id" as any, w.mux_asset_id);
          cached++;
        } else if (r.state === "errored") {
          await supabaseAdmin.from("webinars").update({ transcript_status: "errored" } as any).eq("id", w.id).eq("mux_asset_id" as any, w.mux_asset_id);
        } else if (w.transcript_status !== "preparing") {
          await supabaseAdmin.from("webinars").update({ transcript_status: "preparing" } as any).eq("id", w.id);
        }
      } catch { /* retry next tick */ }
    }),
  );
  return { ok: true, checked: list.length, cached };
}

export const getMuxTranscript = createServerFn({ method: "POST" })
  .inputValidator(z.object({ assetId: z.string(), accessToken: z.string().min(1), webinarId: z.string().uuid().optional() }).parse)
  .handler(async ({ data }) => {
    const userId = await requireUser(data.accessToken);
    await assertAssetAccess(data.assetId, userId);

    // Cache hit → instant (the harvester usually populates this before the host asks).
    if (data.webinarId) {
      const { data: w } = await supabaseAdmin.from("webinars").select("host_id,transcript_cues").eq("id", data.webinarId).maybeSingle();
      // Only the webinar's host (or an admin) may read or overwrite its stored transcript.
      if (!w || ((w as any).host_id !== userId && !(await isAdminUser(userId)))) throw new Error("Not the host");
      const cached = (w as any)?.transcript_cues as TranscriptCue[] | null;
      if (Array.isArray(cached) && cached.length) {
        return { ready: true as const, errored: false, cues: cached, plainText: cached.map((c) => c.text).join(" ") };
      }
    }

    const r = await fetchAssetTranscript(data.assetId);
    if (r.state === "errored") return { ready: false as const, errored: true };
    if (r.state !== "ready") return { ready: false as const, errored: false };
    // Cache on first successful fetch so it's instant next time.
    if (data.webinarId) {
      await supabaseAdmin.from("webinars").update({ transcript_cues: r.cues, transcript_status: "ready" } as any).eq("id", data.webinarId);
    }
    return { ready: true as const, errored: false, cues: r.cues, plainText: r.cues.map((c) => c.text).join(" ") };
  });
