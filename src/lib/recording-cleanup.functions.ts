import Mux from "@mux/mux-node";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

function getMux() {
  const tokenId = process.env.MUX_TOKEN_ID;
  const tokenSecret = process.env.MUX_TOKEN_SECRET;
  if (!tokenId || !tokenSecret) throw new Error("Mux credentials not configured");
  return new Mux({ tokenId, tokenSecret });
}

type ExpiredRecording = { id: string; mux_asset_id: string | null; file_path: string | null };

// Deletes Free-tier recordings older than 7 days (see get_expired_free_recordings,
// which already excludes anything currently promoted as a webinar's live replay).
// Called from the /tick hook (external cron), never from the client.
export async function runRecordingCleanup() {
  const supabase = supabaseAdmin;
  const { data: expired, error } = await supabase.rpc("get_expired_free_recordings" as any);
  if (error) return { error: error.message };

  const bucket = process.env.SUPABASE_S3_BUCKET || "Recordings";
  const failures: { id: string; error: string }[] = [];

  // Cap per run and process in parallel so a large backlog can't overrun the
  // cron's request timeout — the rest is picked up on the next tick.
  const batch = ((expired ?? []) as ExpiredRecording[]).slice(0, 15);
  const outcomes = await Promise.all(
    batch.map(async (rec) => {
      try {
        if (rec.mux_asset_id) {
          try {
            await getMux().video.assets.delete(rec.mux_asset_id);
          } catch (e: any) {
            if (e?.status !== 404) throw e;
          }
        }
        if (rec.file_path) {
          await supabase.storage.from(bucket).remove([rec.file_path]);
        }
        const { error: delErr } = await (supabase as any).from("recordings").delete().eq("id", rec.id);
        if (delErr) throw new Error(delErr.message);
        return true;
      } catch (e) {
        failures.push({ id: rec.id, error: (e as Error).message });
        return false;
      }
    }),
  );
  const deleted = outcomes.filter(Boolean).length;
  return { ok: true, deleted, failures };
}
