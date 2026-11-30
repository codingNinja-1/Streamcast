import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, CheckCircle2, Plus, Upload, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useUserPlan } from "@/hooks/use-user-plan";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { slugify } from "@/lib/slug";
import { parseYouTubeId } from "@/lib/youtube";
import { fetchYouTubeDuration } from "@/lib/youtube.functions";
import { createMuxUpload, deleteMuxAsset, getMuxUploadStatus } from "@/lib/mux.functions";
import { PageHeader } from "@/components/page-header";

export const Route = createFileRoute("/_app/dashboard/new")({
  component: NewWebinar,
});

type RecType = "daily" | "multi" | "weekly" | "jit";
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function NewWebinar() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isPro } = useUserPlan();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [duration, setDuration] = useState(60);
  const [durationAuto, setDurationAuto] = useState(false);
  const [busy, setBusy] = useState(false);

  // Automated
  const [isAutomated, setIsAutomated] = useState(false);
  const [recType, setRecType] = useState<RecType>("daily");
  const [times, setTimes] = useState<string[]>(["14:00"]);
  const [weeklySlots, setWeeklySlots] = useState<{ dow: number; time: string }[]>([{ dow: 1, time: "14:00" }]);
  const [tz, setTz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [youtubeUrl, setYoutubeUrl] = useState("");

  // Mux upload (preferred over YouTube — no platform branding/chrome)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createUpload = useServerFn(createMuxUpload);
  const getUploadStatus = useServerFn(getMuxUploadStatus);
  const deleteAsset = useServerFn(deleteMuxAsset);
  const ytDuration = useServerFn(fetchYouTubeDuration);
  const [uploadStatus, setUploadStatus] = useState<"idle" | "uploading" | "processing" | "ready" | "error">("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [muxAssetId, setMuxAssetId] = useState<string | null>(null);
  const [muxPlaybackId, setMuxPlaybackId] = useState<string | null>(null);

  // Round video length up to whole minutes, clamped to the field's range.
  function applyDurationSeconds(sec: number | null | undefined) {
    if (!sec || !isFinite(sec) || sec <= 0) return;
    const mins = Math.min(480, Math.max(15, Math.ceil(sec / 60)));
    setDuration(mins);
    setDurationAuto(true);
  }

  // Auto-fill duration from a pasted YouTube URL (live/premiere URLs return null).
  async function detectYoutubeDuration(url: string) {
    if (!parseYouTubeId(url) || muxPlaybackId) return;
    try {
      const accessToken = (await supabase.auth.getSession()).data.session?.access_token ?? "";
      const { seconds } = await ytDuration({ data: { url, accessToken } });
      applyDurationSeconds(seconds);
    } catch { /* leave the default duration if detection fails */ }
  }

  // Read the true length straight from the file in the browser (no waiting on
  // Mux) so the duration field fills the instant a video is picked.
  function readFileDuration(file: File): Promise<number | null> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(v.duration); };
      v.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
      v.src = url;
    });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Fill duration immediately from the file's own metadata.
    readFileDuration(file).then(applyDurationSeconds);
    setUploadStatus("uploading");
    setUploadProgress(0);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const origin = window.location.origin;
      const { uploadId: uid, uploadUrl } = await createUpload({ data: { corsOrigin: origin, accessToken } });
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
        };
        xhr.onload = () => (xhr.status < 400 ? resolve() : reject(new Error("Upload failed")));
        xhr.onerror = () => reject(new Error("Upload failed"));
        if (!uploadUrl) return reject(new Error("Upload failed"));
        xhr.open("PUT", uploadUrl);
        xhr.send(file);
      });
      setUploadStatus("processing");
      setUploadProgress(100);
      const poll = setInterval(async () => {
        try {
          const result = await getUploadStatus({ data: { uploadId: uid, accessToken } });
          if (result.assetStatus === "ready" && result.playbackId && result.assetId) {
            clearInterval(poll);
            setMuxAssetId(result.assetId);
            setMuxPlaybackId(result.playbackId);
            applyDurationSeconds(result.durationSeconds); // authoritative length from Mux
            setUploadStatus("ready");
            toast.success("Video ready!");
          } else if (result.assetStatus === "errored") {
            clearInterval(poll);
            setUploadStatus("error");
            toast.error("Video processing failed");
          }
        } catch { clearInterval(poll); setUploadStatus("error"); }
      }, 3000);
    } catch (err) {
      setUploadStatus("error");
      toast.error((err as Error).message);
    } finally {
      e.target.value = "";
    }
  }

  async function handleRemoveUpload() {
    if (muxAssetId) {
      try {
        const { data: sess } = await supabase.auth.getSession();
        const accessToken = sess.session?.access_token;
        if (accessToken) await deleteAsset({ data: { assetId: muxAssetId, accessToken } });
      } catch { /* best effort */ }
    }
    setMuxAssetId(null);
    setMuxPlaybackId(null);
    setUploadStatus("idle");
  }

  function addTime() {
    setTimes([...times, "18:00"]);
  }
  function removeTime(i: number) {
    setTimes(times.filter((_, idx) => idx !== i));
  }
  function addSlot() {
    setWeeklySlots([...weeklySlots, { dow: 1, time: "14:00" }]);
  }
  function removeSlot(i: number) {
    setWeeklySlots(weeklySlots.filter((_, idx) => idx !== i));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;

    if (isAutomated) {
      const hasYoutube = youtubeUrl.trim() && parseYouTubeId(youtubeUrl);
      if (!muxPlaybackId && !hasYoutube) {
        return toast.error("Upload a video or add a valid YouTube URL.");
      }
      if ((recType === "daily" || recType === "multi") && times.length === 0) return toast.error("Add at least one time.");
      if (recType === "weekly" && weeklySlots.length === 0) return toast.error("Add at least one weekly slot.");
    }

    setBusy(true);
    try {
      const baseSlug = slugify(title);
      const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;

      const recurrence = isAutomated
        ? recType === "jit"
          ? { type: "jit", every: 5 }
          : recType === "weekly"
          ? { type: "weekly", slots: weeklySlots }
          : { type: recType, times }
        : null;

      const { data, error } = await supabase
        .from("webinars")
        .insert({
          host_id: user.id,
          title,
          slug,
          description: description || null,
          scheduled_at: new Date(date).toISOString(),
          duration_min: duration,
          status: isAutomated ? "scheduled" : "scheduled",
          is_automated: isAutomated,
          recurrence,
          timezone: tz,
          youtube_url: isAutomated ? (youtubeUrl.trim() || null) : null,
          mux_asset_id: isAutomated ? muxAssetId : null,
          mux_playback_id: isAutomated ? muxPlaybackId : null,
        } as any)
        .select()
        .single();
      if (error) throw error;

      // For automated webinars, immediately seed occurrences
      if (isAutomated) {
        await supabase.rpc("generate_webinar_occurrences", { _webinar_id: data.id });
      }

      toast.success("Webinar created");
      navigate({ to: "/dashboard/webinars/$id", params: { id: data.id } });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not create webinar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full p-6 md:p-8">
      <Link to="/dashboard" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>
      <PageHeader
        eyebrow="CREATE"
        title="New webinar"
        subtitle="A one-time live session, or an automated webinar that runs on a recurring schedule."
      />

      {/* Two columns on wide screens: the details on the left, the schedule on the right */}
      <form onSubmit={handleSubmit} className="mt-8 grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-5 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
        <h2 className="text-base font-semibold">Details</h2>
        <div className="space-y-1.5">
          <Label htmlFor="title">Title</Label>
          <Input id="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="How we 10x'd onboarding conversions" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="desc">Description</Label>
          <Textarea id="desc" rows={8} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What attendees will learn…" />
        </div>
        </div>

        <div className="space-y-5 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
        <h2 className="text-base font-semibold">Schedule and video</h2>

        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-4">
          <div>
            <div className="flex items-center gap-1.5 font-medium">
              Automated (recurring)
              {!isPro && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  <Sparkles className="h-3 w-3" /> PRO
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              Auto-starts on a schedule with a video — no host needed.
              {!isPro && <> <Link to="/dashboard/billing" className="text-primary underline">Upgrade to Pro</Link> to unlock.</>}
            </div>
          </div>
          <Switch
            checked={isAutomated}
            disabled={!isPro}
            onCheckedChange={(v) => {
              if (!isPro) { toast.error("Recurring webinars are a Pro feature. Upgrade to unlock."); return; }
              setIsAutomated(v);
            }}
          />
        </div>

        {!isAutomated ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="date">Scheduled at</Label>
              <Input id="date" type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="duration">Duration (minutes)</Label>
              <Input id="duration" type="number" required min={15} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
            </div>
          </div>
        ) : (
          <div className="space-y-4 rounded-lg border border-border p-4">
            <div className="space-y-1.5">
              <Label>Schedule type</Label>
              <div className="flex flex-wrap gap-2">
                {(["jit", "daily", "multi", "weekly"] as RecType[]).map((t) => (
                  <button
                    type="button"
                    key={t}
                    onClick={() => setRecType(t)}
                    className={`rounded-full border px-3 py-1.5 text-sm ${recType === t ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    {t === "jit" ? "Every 5 minutes" : t === "daily" ? "Daily" : t === "multi" ? "Multiple times/day" : "Weekly"}
                  </button>
                ))}
              </div>
            </div>

            {recType === "jit" ? (
              <div className="space-y-2">
                <Label>A new session starts every 5 minutes</Label>
                <p className="text-xs text-muted-foreground">
                  All day, on the clock (8:50, 8:55, 9:00…). Visitors always see the next session, at most 5 minutes away, with a countdown and no times to pick.
                </p>
              </div>
            ) : recType !== "weekly" ? (
              <div className="space-y-2">
                <Label>Times of day ({tz})</Label>
                {times.map((t, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input
                      type="time"
                      value={t}
                      onChange={(e) => {
                        const next = [...times];
                        next[i] = e.target.value;
                        setTimes(next);
                      }}
                    />
                    {times.length > 1 && (
                      <Button type="button" size="icon" variant="ghost" onClick={() => removeTime(i)}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
                {recType === "multi" && (
                  <Button type="button" size="sm" variant="outline" onClick={addTime}>
                    <Plus className="mr-1 h-4 w-4" /> Add time
                  </Button>
                )}
                
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Weekly slots ({tz})</Label>
                {weeklySlots.map((s, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <select
                      className="rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={s.dow}
                      onChange={(e) => {
                        const next = [...weeklySlots];
                        next[i] = { ...s, dow: Number(e.target.value) };
                        setWeeklySlots(next);
                      }}
                    >
                      {DOW.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
                    </select>
                    <Input
                      type="time"
                      value={s.time}
                      onChange={(e) => {
                        const next = [...weeklySlots];
                        next[i] = { ...s, time: e.target.value };
                        setWeeklySlots(next);
                      }}
                    />
                    {weeklySlots.length > 1 && (
                      <Button type="button" size="icon" variant="ghost" onClick={() => removeSlot(i)}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={addSlot}>
                  <Plus className="mr-1 h-4 w-4" /> Add slot
                </Button>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dur2">Duration (minutes)</Label>
                <Input id="dur2" type="number" required min={15} max={480} value={duration} onChange={(e) => { setDuration(Number(e.target.value)); setDurationAuto(false); }} />
                <p className="text-xs text-muted-foreground">
                  {durationAuto ? "Auto-detected from your video — edit if needed." : "Fills automatically once you add a video."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tz">Timezone</Label>
                <Input id="tz" value={tz} onChange={(e) => setTz(e.target.value)} placeholder="e.g. America/New_York" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Video source (required)</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadStatus === "uploading" || uploadStatus === "processing"}
                >
                  {uploadStatus === "uploading" ? (
                    <>Uploading… {uploadProgress}%</>
                  ) : uploadStatus === "processing" ? (
                    <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" /> Processing…</>
                  ) : muxPlaybackId ? (
                    <><CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-500" /> Video uploaded</>
                  ) : (
                    <><Upload className="mr-1.5 h-3.5 w-3.5" /> Upload video file</>
                  )}
                </Button>
                {muxPlaybackId && (
                  <button type="button" onClick={handleRemoveUpload} className="text-xs text-muted-foreground underline hover:text-foreground">
                    Remove
                  </button>
                )}
                <input ref={fileInputRef} type="file" accept="video/*" className="hidden" onChange={handleFileSelect} />
              </div>

              <div className="flex items-center py-1">
                <div className="flex-1 border-t border-border" />
                <span className="px-2 text-xs text-muted-foreground">or</span>
                <div className="flex-1 border-t border-border" />
              </div>

              <Input
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                onBlur={(e) => detectYoutubeDuration(e.target.value)}
                placeholder="Paste a YouTube URL instead"
                disabled={!!muxPlaybackId}
              />
              <p className="text-xs text-muted-foreground">
                Uploading gives a clean player with no YouTube branding or suggested videos. Plays automatically at each scheduled occurrence either way.
              </p>
            </div>
          </div>
        )}

        </div>

        <div className="flex justify-end gap-2 xl:col-span-2">
          <Link to="/dashboard"><Button type="button" variant="ghost">Cancel</Button></Link>
          <Button type="submit" disabled={busy} className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            {busy ? "Creating…" : "Create webinar"}
          </Button>
        </div>
      </form>
    </div>
  );
}
