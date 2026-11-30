import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Plus, X, Video } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { parseYouTubeId } from "@/lib/youtube";
import { fetchYouTubeDuration } from "@/lib/youtube.functions";
import { getMuxVideoDuration } from "@/lib/mux.functions";
import { PageHeader } from "@/components/page-header";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useUserPlan } from "@/hooks/use-user-plan";
import { MuxVideoUpload } from "@/components/mux-video-upload";

export const Route = createFileRoute("/_app/dashboard/webinars/$id/edit")({
  component: EditWebinar,
});

type RecType = "daily" | "multi" | "weekly" | "jit";
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
}

function EditWebinar() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin } = useIsAdmin();
  const { isPro } = useUserPlan();

  const { data: webinar, isLoading } = useQuery({
    queryKey: ["webinar", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("webinars").select("*").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [duration, setDuration] = useState(60);
  const [isAutomated, setIsAutomated] = useState(false);
  const [recType, setRecType] = useState<RecType>("daily");
  const [times, setTimes] = useState<string[]>(["14:00"]);
  const [weeklySlots, setWeeklySlots] = useState<{ dow: number; time: string }[]>([{ dow: 1, time: "14:00" }]);
  const [tz, setTz] = useState("UTC");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [fetchingDuration, setFetchingDuration] = useState(false);
  const getVideoDuration = useServerFn(getMuxVideoDuration);
  const ytDuration = useServerFn(fetchYouTubeDuration);

  // Auto-fill duration from a pasted YouTube URL (on blur). Mux uploads use the
  // "From video" button instead. Live/premiere URLs return null → leave as-is.
  async function detectYoutubeDuration(url: string) {
    if (!parseYouTubeId(url)) return;
    setFetchingDuration(true);
    try {
      const accessToken = (await supabase.auth.getSession()).data.session?.access_token ?? "";
      const { seconds } = await ytDuration({ data: { url, accessToken } });
      if (seconds && seconds > 0) {
        const mins = Math.min(480, Math.max(15, Math.ceil(seconds / 60)));
        setDuration(mins);
        toast.success(`Duration set to ${mins} min from the video.`);
      }
    } catch { /* leave the current duration */ }
    finally { setFetchingDuration(false); }
  }

  async function fillDurationFromVideo() {
    const assetId = (webinar as any)?.mux_asset_id;
    if (!assetId) return;
    setFetchingDuration(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const { durationSeconds } = await getVideoDuration({ data: { assetId, accessToken } });
      if (durationSeconds) {
        setDuration(Math.ceil(durationSeconds / 60));
        toast.success(`Duration set to ${Math.ceil(durationSeconds / 60)} min from video.`);
      }
    } catch {
      toast.error("Could not read duration from video.");
    } finally {
      setFetchingDuration(false);
    }
  }

  // Fill the form once. The webinar refetches after a video upload, and that
  // must not wipe edits that haven't been saved yet.
  const filled = useRef(false);
  useEffect(() => {
    if (!webinar || filled.current) return;
    filled.current = true;
    setTitle(webinar.title);
    setDescription(webinar.description ?? "");
    setDate(toLocalInput(webinar.scheduled_at));
    setDuration(webinar.duration_min);
    setIsAutomated(!!webinar.is_automated);
    setTz(webinar.timezone || "UTC");
    setYoutubeUrl(webinar.youtube_url ?? "");
    const r = webinar.recurrence as { type?: RecType; times?: string[]; slots?: { dow: number; time: string }[] } | null;
    if (r?.type) {
      setRecType(r.type);
      if (r.times) setTimes(r.times);
      if (r.slots) setWeeklySlots(r.slots);
    }
  }, [webinar]);

  if (isLoading || !webinar) return <div className="p-10 text-center text-muted-foreground">Loading…</div>;

  const editingAsAdmin = isAdmin && webinar.host_id !== user?.id;
  // Same rule as the database: a recurring webinar's host needs Pro to add a
  // video. An admin's own plan doesn't matter; the database checks the host's.
  const videoLocked = !!webinar.is_automated && !isPro && !editingAsAdmin;

  function videoReady(seconds: number | null) {
    if (!seconds) return;
    const mins = Math.min(480, Math.max(15, Math.ceil(seconds / 60)));
    setDuration(mins);
    toast.success(`Duration set to ${mins} min from the video. Save to keep it.`);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isAutomated) {
      const hasYoutube = youtubeUrl.trim() && parseYouTubeId(youtubeUrl);
      if (!(webinar as any)?.mux_playback_id && !hasYoutube) {
        return toast.error("Upload a video or add a valid YouTube URL.");
      }
      if ((recType === "daily" || recType === "multi") && times.length === 0) return toast.error("Add at least one time.");
      if (recType === "weekly" && weeklySlots.length === 0) return toast.error("Add at least one weekly slot.");
    }
    setBusy(true);
    try {
      const recurrence = isAutomated
        ? recType === "jit"
          ? { type: "jit", every: 5 }
          : recType === "weekly"
          ? { type: "weekly", slots: weeklySlots }
          : { type: recType, times }
        : null;
      // .select() so an update that RLS skips is reported instead of "updated".
      const { data: saved, error } = await supabase
        .from("webinars")
        .update({
          title,
          description: description || null,
          scheduled_at: new Date(date).toISOString(),
          duration_min: duration,
          is_automated: isAutomated,
          recurrence,
          timezone: tz,
          youtube_url: youtubeUrl.trim() || null,
        })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!saved?.length) throw new Error("You don't have permission to edit this webinar.");
      if (isAutomated) {
        await supabase.rpc("generate_webinar_occurrences", { _webinar_id: id });
      }
      toast.success("Webinar updated");
      navigate({ to: "/dashboard/webinars/$id", params: { id } });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save changes");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full p-6 md:p-8">
      <Link to="/dashboard/webinars/$id" params={{ id }} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>
      <PageHeader eyebrow="EDIT" title={title || "Edit webinar"} subtitle="Change the details, schedule or video. Registrants keep their links." />
      {editingAsAdmin && (
        <div className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          <span className="font-semibold">Admin access.</span> This is another host's webinar. Changes you save here go to their account.
        </div>
      )}

      {/* Two columns on wide screens: the details on the left, the schedule on the right */}
      <form onSubmit={handleSubmit} className="mt-8 grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-5 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
        <h2 className="text-base font-semibold">Details</h2>
        <div className="space-y-1.5">
          <Label htmlFor="title">Title</Label>
          <Input id="title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="desc">Description</Label>
          <Textarea id="desc" rows={8} maxLength={5000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        </div>

        <div className="space-y-5 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
        <h2 className="text-base font-semibold">Schedule and video</h2>

        <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-4">
          <div>
            <div className="font-medium">Video</div>
            <div className="text-xs text-muted-foreground">
              {(webinar as any).mux_playback_id
                ? "Uploaded and ready. It's saved to the webinar straight away."
                : "Upload the webinar video. It's saved to the webinar as soon as it finishes processing."}
            </div>
          </div>
          <MuxVideoUpload
            webinarId={id}
            muxAssetId={(webinar as any).mux_asset_id ?? null}
            muxPlaybackId={(webinar as any).mux_playback_id ?? null}
            locked={videoLocked}
            onReady={videoReady}
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-4">
          <div>
            <div className="font-medium">Automated (recurring)</div>
            <div className="text-xs text-muted-foreground">Auto-starts on a schedule with a YouTube video — no host needed.</div>
          </div>
          <Switch checked={isAutomated} onCheckedChange={setIsAutomated} />
        </div>

        {!isAutomated ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="date">Scheduled at</Label>
              <Input id="date" type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="duration">Duration (minutes)</Label>
              <div className="flex gap-2">
                <Input id="duration" type="number" required min={15} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
                {(webinar as any)?.mux_asset_id && (
                  <Button type="button" variant="outline" size="sm" onClick={fillDurationFromVideo} disabled={fetchingDuration} className="shrink-0">
                    <Video className="mr-1 h-3.5 w-3.5" />
                    {fetchingDuration ? "…" : "From video"}
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="yt">YouTube URL (optional)</Label>
              <Input id="yt" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)} onBlur={(e) => detectYoutubeDuration(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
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
                    <Input type="time" value={t} onChange={(e) => { const n = [...times]; n[i] = e.target.value; setTimes(n); }} />
                    {times.length > 1 && (
                      <Button type="button" size="icon" variant="ghost" onClick={() => setTimes(times.filter((_, idx) => idx !== i))}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
                {recType === "multi" && (
                  <Button type="button" size="sm" variant="outline" onClick={() => setTimes([...times, "18:00"])}>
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
                      onChange={(e) => { const n = [...weeklySlots]; n[i] = { ...s, dow: Number(e.target.value) }; setWeeklySlots(n); }}
                    >
                      {DOW.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
                    </select>
                    <Input type="time" value={s.time} onChange={(e) => { const n = [...weeklySlots]; n[i] = { ...s, time: e.target.value }; setWeeklySlots(n); }} />
                    {weeklySlots.length > 1 && (
                      <Button type="button" size="icon" variant="ghost" onClick={() => setWeeklySlots(weeklySlots.filter((_, idx) => idx !== i))}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
                <Button type="button" size="sm" variant="outline" onClick={() => setWeeklySlots([...weeklySlots, { dow: 1, time: "14:00" }])}>
                  <Plus className="mr-1 h-4 w-4" /> Add slot
                </Button>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dur2">Duration (minutes)</Label>
                <div className="flex gap-2">
                  <Input id="dur2" type="number" required min={15} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
                  {(webinar as any)?.mux_asset_id && (
                    <Button type="button" variant="outline" size="sm" onClick={fillDurationFromVideo} disabled={fetchingDuration} className="shrink-0">
                      <Video className="mr-1 h-3.5 w-3.5" />
                      {fetchingDuration ? "…" : "From video"}
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tz">Timezone</Label>
                <Input id="tz" value={tz} onChange={(e) => setTz(e.target.value)} placeholder="e.g. America/New_York" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="yt2">
                YouTube URL {(webinar as any)?.mux_playback_id ? "(optional — video already uploaded)" : "(required if no video is uploaded)"}
              </Label>
              <Input id="yt2" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)} onBlur={(e) => detectYoutubeDuration(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
              {(webinar as any)?.mux_playback_id && (
                <p className="flex items-center gap-1 text-xs text-emerald-500">
                  <Video className="h-3 w-3" /> A video is already uploaded for this webinar — no YouTube URL needed.
                </p>
              )}
            </div>
          </div>
        )}

        </div>

        <div className="flex justify-end gap-2 xl:col-span-2">
          <Link to="/dashboard/webinars/$id" params={{ id }}><Button type="button" variant="ghost">Cancel</Button></Link>
          <Button type="submit" disabled={busy} className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  );
}
