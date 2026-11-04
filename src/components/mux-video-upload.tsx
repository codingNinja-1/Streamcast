import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Lock, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { createMuxUpload, getMuxUploadStatus, deleteMuxAsset } from "@/lib/mux.functions";

export function ProVideoLock() {
  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <Lock className="h-3.5 w-3.5 text-primary" /> Pro feature
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Adding a video to a recurring webinar requires Pro.{" "}
        <Link to="/dashboard/billing" className="text-primary underline">Upgrade</Link> to unlock.
      </p>
    </div>
  );
}

// Upload, replace or remove a webinar's Mux video. The video is saved to the
// webinar as soon as Mux finishes processing it (by this page, or by the tick
// if the uploader has left); onReady gets its length so a form can fill in the
// duration.
export function MuxVideoUpload({
  webinarId,
  muxAssetId,
  muxPlaybackId,
  locked = false,
  onReady,
}: {
  webinarId: string;
  muxAssetId: string | null;
  muxPlaybackId: string | null;
  locked?: boolean;
  onReady?: (durationSeconds: number | null) => void;
}) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [status, setStatus] = useState<"idle" | "uploading" | "processing" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const createUpload = useServerFn(createMuxUpload);
  const getUploadStatus = useServerFn(getMuxUploadStatus);
  const deleteAsset = useServerFn(deleteMuxAsset);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  async function accessToken() {
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) throw new Error("Not signed in");
    return token;
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setStatus("uploading");
    setProgress(0);
    try {
      const token = await accessToken();
      const { uploadId, uploadUrl } = await createUpload({ data: { corsOrigin: window.location.origin, accessToken: token, webinarId } });
      if (!uploadUrl) throw new Error("Upload failed");
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) setProgress(Math.round((ev.loaded / ev.total) * 100));
        };
        xhr.onload = () => (xhr.status < 400 ? resolve() : reject(new Error("Upload failed")));
        xhr.onerror = () => reject(new Error("Upload failed"));
        xhr.open("PUT", uploadUrl);
        xhr.send(file);
      });
      setStatus("processing");
      setProgress(100);
      pollRef.current = setInterval(async () => {
        try {
          const result = await getUploadStatus({ data: { uploadId, accessToken: token } });
          if (result.assetStatus === "ready" && result.playbackId && result.assetId) {
            if (pollRef.current) clearInterval(pollRef.current);
            // .select() so a save that RLS skips is reported, not "ready". The old
            // video's transcript is cleared; the tick harvests the new one.
            const { data: saved, error } = await supabase
              .from("webinars")
              .update({ mux_asset_id: result.assetId, mux_playback_id: result.playbackId, transcript_cues: null, transcript_status: null } as any)
              .eq("id", webinarId)
              .select("id");
            if (error) throw error;
            if (!saved?.length) throw new Error("You don't have permission to change this webinar's video.");
            await qc.invalidateQueries({ queryKey: ["webinar", webinarId] });
            setStatus("idle");
            onReady?.(result.durationSeconds ?? null);
            toast.success("Video ready!");
          } else if (result.assetStatus === "errored") {
            if (pollRef.current) clearInterval(pollRef.current);
            setStatus("error");
            toast.error("Video processing failed");
          }
        } catch (err) {
          if (pollRef.current) clearInterval(pollRef.current);
          setStatus("error");
          toast.error((err as Error).message);
        }
      }, 3000);
    } catch (err) {
      setStatus("error");
      toast.error((err as Error).message);
    }
  }

  async function handleRemove() {
    if (!muxAssetId) return;
    if (!confirm("Remove this video? It will be deleted from Mux.")) return;
    try {
      await deleteAsset({ data: { assetId: muxAssetId, accessToken: await accessToken() } });
      const { error } = await supabase.from("webinars").update({ mux_asset_id: null, mux_playback_id: null, transcript_cues: null, transcript_status: null } as any).eq("id", webinarId);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["webinar", webinarId] });
      setStatus("idle");
      toast.success("Video removed");
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  const busy = status === "uploading" || status === "processing";
  return (
    <>
      {muxPlaybackId && !busy ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> Ready
          </div>
          {!locked && (
            <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              <Upload className="mr-1 h-3.5 w-3.5" /> Replace
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={handleRemove}>Remove</Button>
        </div>
      ) : locked ? (
        <ProVideoLock />
      ) : status === "uploading" ? (
        <div className="space-y-1.5">
          <div className="text-xs text-muted-foreground">Uploading… {progress}%</div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-gradient-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      ) : status === "processing" ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          Processing… you can leave this page. The video is added to the webinar when it's ready.
        </div>
      ) : status === "error" ? (
        <div className="flex items-center gap-2">
          <span className="text-xs text-destructive">Upload failed</span>
          <Button type="button" variant="outline" size="sm" onClick={() => { setStatus("idle"); fileInputRef.current?.click(); }}>Retry</Button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
          <Upload className="mr-1 h-3.5 w-3.5" /> Upload video
        </Button>
      )}
      <input ref={fileInputRef} type="file" accept="video/*" className="hidden" onChange={handleFileSelect} />
    </>
  );
}
