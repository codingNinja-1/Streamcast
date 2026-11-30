import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CornerDownRight, ExternalLink, Copy, Trash2, Users, Radio, Youtube, Save, Pencil, CreditCard, Upload, CheckCircle2, Film, Code2, Sparkles, MessageSquare, Trash, FileText, X, Lock, Target, BarChart3, RotateCw, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatScheduled } from "@/components/webinar-status";
import { ShareButton } from "@/components/share-button";
import { parseYouTubeId } from "@/lib/youtube";
import { scheduleLine, thumbnailUrl } from "@/lib/webinar-display";
import { fetchYouTubeDuration } from "@/lib/youtube.functions";
import { getMuxTranscript, type TranscriptCue } from "@/lib/mux.functions";
import { MuxVideoUpload, ProVideoLock } from "@/components/mux-video-upload";
import { getRecordings, promoteRecordingToReplay, finalizeRecording } from "@/lib/recording.functions";
import { generateAiChat, extractScriptText, type GeneratedMessage } from "@/lib/ai-chat.functions";
import { toSentences } from "@/lib/transcript-sentences";
import { initializeViewerBoostCheckout, verifyViewerBoost } from "@/lib/paystack.functions";
import { useUserPlan } from "@/hooks/use-user-plan";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { adminEndWebinarSession, adminDeleteWebinar } from "@/lib/admin-webinars.functions";
import { retryFailedEmails } from "@/lib/email-retry.functions";
import { emailGaveUp } from "@/lib/email-status";
import { isMetaPixelId, isTikTokPixelId } from "@/lib/pixels";
import { taggedLink } from "@/lib/traffic-source";
import { toast } from "sonner";
import { GearSpinner, GEAR_SVG_PATH } from "@/components/gear-spinner";
import { TrackedLinksAdmin } from "@/components/tracked-links-admin";
import { AttendanceSection } from "@/components/attendance-section";

const TABS = ["showings", "room", "comments", "registrants", "emails", "handouts", "promote"] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_app/dashboard/webinars/$id")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    (TABS as readonly string[]).includes(s.tab as string) ? { tab: s.tab as Tab } : {},
  component: WebinarDetail,
});

function RecordingsSection({ webinarId }: { webinarId: string }) {
  const fetchRecordings = useServerFn(getRecordings);
  const promoteReplay = useServerFn(promoteRecordingToReplay);
  const qc = useQueryClient();

  const { data: recordings, isLoading } = useQuery({
    queryKey: ["recordings", webinarId],
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) return [];
      return fetchRecordings({ data: { webinarId, accessToken } });
    },
    refetchInterval: 15000,
  });

  const retryIngest = useServerFn(finalizeRecording);
  const retryMux = useMutation({
    mutationFn: async (rec: any) => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      await retryIngest({ data: { recordingId: rec.id, webinarId, filePath: rec.file_path, accessToken } });
      toast.success("Submitted to Mux — check back in a minute");
      qc.invalidateQueries({ queryKey: ["recordings", webinarId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const promote = useMutation({
    mutationFn: async (recordingId: string) => {
      if (!confirm("Use this recording as the replay for all future occurrences? This will replace any existing video.")) return;
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      await promoteReplay({ data: { webinarId, recordingId, accessToken } });
      toast.success("Recording promoted — webinar is now set to automated replay mode");
      qc.invalidateQueries({ queryKey: ["webinar", webinarId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return null;
  if (!recordings?.length) return null;

  function fmtDuration(s: number | null) {
    if (!s) return "—";
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${String(sec).padStart(2, "0")}`;
  }

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <h2 className="mb-4 text-base font-semibold">Recordings</h2>
      <div className="space-y-3">
        {recordings.map((rec: any) => (
          <div key={rec.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">
                {rec.label || new Date(rec.started_at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </div>
              <div className="text-xs text-muted-foreground">
                {rec.stopped_at ? (
                  rec.mux_playback_id ? (
                    <span className="text-emerald-400">Ready · {fmtDuration(rec.duration_seconds)}</span>
                  ) : rec.processing_error ? (
                    <span className="text-red-400" title={rec.processing_error}>Error: {rec.processing_error}</span>
                  ) : (
                    <span className="animate-pulse text-muted-foreground">
                      {rec.egress_status === "complete" ? "Uploading to Mux…" : rec.egress_status ? `Egress: ${rec.egress_status}` : "Processing…"}
                    </span>
                  )
                ) : (
                  <span className="text-red-400">● Recording</span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {rec.file_path && !rec.mux_playback_id && (rec.processing_error || !rec.mux_asset_id) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => retryMux.mutate(rec)}
                  disabled={retryMux.isPending}
                >
                  {rec.mux_asset_id ? "Retry Mux" : "Submit to Mux"}
                </Button>
              )}
              {rec.mux_playback_id && (
                <a
                  href={`https://stream.mux.com/${rec.mux_playback_id}.m3u8`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-primary hover:underline"
                >
                  Preview
                </a>
              )}
              {rec.mux_playback_id && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => promote.mutate(rec.id)}
                  disabled={promote.isPending}
                >
                  Use as replay
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="text-muted-foreground hover:text-destructive"
                onClick={async () => {
                  if (!confirm("Delete this recording?")) return;
                  await (supabase as any).from("recordings").delete().eq("id", rec.id);
                  qc.invalidateQueries({ queryKey: ["recordings", webinarId] });
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const CHAT_COUNTRIES = [
  "Nigeria", "Ghana", "Kenya", "South Africa", "Egypt",
  "United States", "United Kingdom", "Canada", "Australia",
  "India", "Pakistan", "Philippines", "Indonesia",
  "United Arab Emirates", "Brazil", "Mexico", "Germany", "France",
];

// Parse the stored value (comma-joined, or legacy single / "International mix")
// into the set of selected countries. Empty = international mix.
function parseCountries(stored: string | null): string[] {
  if (!stored) return [];
  return stored.split(",").map((s) => s.trim()).filter((s) => s && s !== "International mix" && CHAT_COUNTRIES.includes(s));
}

function AiChatSection({ webinarId, title, durationMin, muxAssetId, initialCountry, initialTranscript, unlocked = false }: { webinarId: string; title: string; durationMin: number; muxAssetId: string | null; initialCountry: string | null; initialTranscript: TranscriptCue[] | null; unlocked?: boolean }) {
  const plan = useUserPlan();
  // An admin editing someone else's webinar: the server checks the host's plan.
  const isPro = plan.isPro || unlocked;
  const planLoading = plan.isLoading && !unlocked;
  const [countries, setCountries] = useState<string[]>(parseCountries(initialCountry));
  // Value passed to the generator: the selected countries, or "International mix".
  const country = countries.length ? countries.join(", ") : "International mix";

  async function toggleCountry(c: string) {
    const next = countries.includes(c) ? countries.filter((x) => x !== c) : [...countries, c];
    setCountries(next);
    // Persist per-webinar so the audience locale is remembered across generations.
    const stored = next.length ? next.join(", ") : "International mix";
    await supabase.from("webinars").update({ chat_country: stored } as any).eq("id", webinarId);
  }
  const generate = useServerFn(generateAiChat);
  const extract = useServerFn(extractScriptText);
  const fetchTranscript = useServerFn(getMuxTranscript);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [script, setScript] = useState("");
  const [uploadedFile, setUploadedFile] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [preview, setPreview] = useState<GeneratedMessage[]>([]);
  const [saving, setSaving] = useState(false);
  // Seed from the cached transcript (harvested in the background from upload) so
  // it displays instantly, no fetch/wait, when one is already available.
  const [transcriptCues, setTranscriptCues] = useState<TranscriptCue[] | null>(
    initialTranscript && initialTranscript.length ? initialTranscript : null,
  );
  const sentenceCount = useMemo(() => (transcriptCues ? toSentences(transcriptCues).length : 0), [transcriptCues]);
  const [checkingTranscript, setCheckingTranscript] = useState(false);
  const [transcriptPreparing, setTranscriptPreparing] = useState(false);
  const transcriptPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Stop any pending transcript poll when the component unmounts.
  useEffect(() => () => { if (transcriptPollRef.current) clearTimeout(transcriptPollRef.current); }, []);

  async function checkTranscriptOnce(): Promise<"ready" | "processing" | "errored"> {
    if (!muxAssetId) return "errored";
    const { data: sess } = await supabase.auth.getSession();
    const accessToken = sess.session?.access_token;
    if (!accessToken) throw new Error("Not signed in");
    const result = await fetchTranscript({ data: { assetId: muxAssetId, accessToken, webinarId } });
    if (result.errored) return "errored";
    if (!result.ready) return "processing";
    setTranscriptCues(result.cues!);
    toast.success(`Transcript loaded — ${result.cues!.length} lines.`);
    return "ready";
  }

  async function handleUseTranscript() {
    if (!muxAssetId || transcriptPreparing) return;
    setCheckingTranscript(true);
    try {
      const state = await checkTranscriptOnce();
      if (state === "errored") {
        toast.error("Transcript generation failed for this video.");
      } else if (state === "processing") {
        // Not ready yet — Mux is still transcribing. Poll in the background and
        // load it automatically the moment it's done, so the host doesn't have
        // to keep clicking.
        setTranscriptPreparing(true);
        toast.info("Preparing transcript from your video — it loads automatically when ready. Long videos can take 10–20 min; you can paste a script below to generate now instead.");
        const started = Date.now();
        const poll = async () => {
          if (Date.now() - started > 12 * 60 * 1000) {
            setTranscriptPreparing(false);
            toast.error("Transcript is taking unusually long — try again shortly, or paste your script.");
            return;
          }
          try {
            const s = await checkTranscriptOnce();
            if (s === "ready") { setTranscriptPreparing(false); return; }
            if (s === "errored") { setTranscriptPreparing(false); toast.error("Transcript generation failed for this video."); return; }
          } catch { /* transient — keep polling */ }
          transcriptPollRef.current = setTimeout(poll, 15000);
        };
        transcriptPollRef.current = setTimeout(poll, 15000);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setCheckingTranscript(false);
    }
  }

  function fmt(secs: number) {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setUploadedFile(file.name);
    try {
      if (file.type === "text/plain" || file.name.endsWith(".txt")) {
        const text = await file.text();
        setScript(text);
      } else {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        const chunk = 8192;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        const base64 = btoa(binary);
        const { data: sess } = await supabase.auth.getSession();
        const accessToken = sess.session?.access_token;
        if (!accessToken) throw new Error("Not signed in");
        const text = await extract({ data: { base64, mimeType: file.type, filename: file.name, accessToken } });
        setScript(text);
      }
      toast.success("Script extracted from file.");
    } catch (err) {
      toast.error("Could not extract text: " + (err as Error).message);
      setUploadedFile(null);
    } finally {
      setExtracting(false);
      e.target.value = "";
    }
  }

  function clearFile() {
    setUploadedFile(null);
    setScript("");
  }

  async function handleGenerate() {
    if (!isPro) return toast.error("AI replay chat is a Pro feature. Upgrade to unlock it.");
    if (!transcriptCues && !script.trim()) return toast.error("Add your video script first.");
    setBusy(true);
    setProgress(0);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");

      // The server generates one batch of segments per call and returns a
      // cursor; loop through all batches so long videos never hit the request
      // timeout, showing progress as we go.
      const collected: GeneratedMessage[] = [];
      let fromChunk = 0;
      let recentNames: string[] = [];
      let totalChunks = 0;
      let calls = 0;
      const base = transcriptCues
        ? { webinarId, accessToken, transcriptCues, durationMinutes: durationMin, webinarTitle: title, country }
        : { webinarId, accessToken, script, durationMinutes: durationMin, webinarTitle: title, country };

      // Safety cap so a persistent rate-limit can't loop forever.
      let stalls = 0;
      let rateLimited = false;
      while (calls < 120) {
        calls++;
        const res = await generate({ data: { ...base, fromChunk, recentNames } });
        collected.push(...res.messages);
        recentNames = res.recentNames ?? [];
        totalChunks = res.totalChunks;
        if (res.nextChunk == null) { setProgress(100); break; }

        // No forward progress = the AI provider is throttling this segment.
        // Don't spin forever on a frozen bar: retry a couple of times, then stop
        // and keep whatever we already have.
        if (res.nextChunk === fromChunk && res.messages.length === 0) {
          stalls++;
          if (stalls >= 2) { rateLimited = true; break; }
        } else {
          stalls = 0;
        }

        setProgress(Math.min(99, Math.round((res.nextChunk / Math.max(1, totalChunks)) * 100)));
        fromChunk = res.nextChunk;
        // Brief pace between batches.
        await new Promise((r) => setTimeout(r, 800));
      }

      // Order everything and keep at least 1s between messages. Transcript
      // replies are nudged a second later rather than dropped, so every
      // sentence keeps its reply; script-mode collisions are just dropped.
      collected.sort((a, b) => a.video_offset_seconds - b.video_offset_seconds);
      const deduped: GeneratedMessage[] = [];
      for (const m of collected) {
        const prev = deduped[deduped.length - 1];
        if (!prev || m.video_offset_seconds - prev.video_offset_seconds >= 1) deduped.push(m);
        else if (transcriptCues) deduped.push({ ...m, video_offset_seconds: prev.video_offset_seconds + 1 });
      }
      setPreview(deduped);
      if (rateLimited) {
        toast.warning(
          `The AI hit a temporary rate limit — kept ${deduped.length} messages. Wait a minute, then Generate again for a full run.`,
          { duration: 8000 },
        );
      } else {
        toast.success(`${deduped.length} messages generated — review and save.`);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (!preview.length) return;
    setSaving(true);
    try {
      const rows = preview.map((m) => ({
        webinar_id: webinarId,
        display_name: m.display_name,
        body: m.body,
        video_offset_seconds: m.video_offset_seconds,
        reaction_delay_seconds: m.reaction_delay_seconds ?? null,
        user_id: null,
        is_ai: true,
      }));
      // A new run replaces the old AI chat; otherwise two sets of replies pile
      // up on the same sentences. Real attendee messages (is_ai false, even
      // from attendees without an account) are left alone.
      const { error: clearError } = await supabase
        .from("chat_messages")
        .delete()
        .eq("webinar_id", webinarId)
        .eq("is_ai" as any, true);
      if (clearError) throw clearError;
      const { error } = await supabase.from("chat_messages").insert(rows);
      if (error) throw error;
      toast.success(`${rows.length} chat messages saved!`);
      setPreview([]);
      setScript("");
      setUploadedFile(null);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleClearAll() {
    if (!confirm("Delete ALL AI-generated chat messages for this webinar? This cannot be undone.")) return;
    const { error } = await supabase
      .from("chat_messages")
      .delete()
      .eq("webinar_id", webinarId)
      .eq("is_ai" as any, true);
    if (error) return toast.error(error.message);
    toast.success("AI chat cleared");
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <Sparkles className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">AI Simulated Chat</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Upload your script or paste it below. AI generates realistic audience reactions timed to the content —
        they appear in replay sessions exactly when the relevant moment plays.
      </p>

      {!planLoading && !isPro && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-center gap-2 text-sm">
            <Lock className="h-4 w-4 text-primary" />
            <span>AI Simulated Chat generation is a <span className="font-medium">Pro</span> feature.</span>
          </div>
          <Link to="/dashboard/billing">
            <Button size="sm" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
              Upgrade to Pro
            </Button>
          </Link>
        </div>
      )}

      <div className="mt-4 space-y-3">
        <div className={!planLoading && !isPro ? "space-y-3 pointer-events-none opacity-40" : "space-y-3"}>
        {muxAssetId && !transcriptCues && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
            <Button variant="outline" size="sm" onClick={handleUseTranscript} disabled={checkingTranscript || transcriptPreparing}>
              {transcriptPreparing ? (
                <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" /> Preparing transcript…</>
              ) : checkingTranscript ? (
                <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" /> Checking…</>
              ) : (
                <><Film className="mr-1.5 h-3.5 w-3.5" /> Use video transcript</>
              )}
            </Button>
            <span className="text-xs text-muted-foreground">
              {transcriptPreparing
                ? "Transcribing your video — loads automatically when ready. Long videos can take 10–20 min. Don't want to wait? Paste or upload your script below and generate now."
                : "Auto-generated from your uploaded video — no script needed"}
            </span>
          </div>
        )}

        {transcriptCues ? (
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            <span>Using video transcript — {transcriptCues.length} lines, real timestamps</span>
            <button onClick={() => setTranscriptCues(null)} className="ml-auto text-xs text-muted-foreground underline hover:text-foreground">
              Use manual script instead
            </button>
          </div>
        ) : (
          <>
            {/* File upload row */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={extracting}
              >
                {extracting ? (
                  <><div className="mr-1.5 h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" /> Extracting…</>
                ) : (
                  <><Upload className="mr-1.5 h-3.5 w-3.5" /> Upload script file</>
                )}
              </Button>
              {uploadedFile && (
                <div className="flex items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1 text-xs">
                  <FileText className="h-3.5 w-3.5 text-primary" />
                  <span className="max-w-[200px] truncate">{uploadedFile}</span>
                  <button onClick={clearFile} className="ml-0.5 text-muted-foreground hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              <span className="text-xs text-muted-foreground">.txt · .pdf · .docx</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.pdf,.docx,.doc"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ai-script" className="text-sm">
                Video script {uploadedFile ? <span className="font-normal text-muted-foreground">(from file)</span> : <span className="font-normal text-muted-foreground">— or paste directly</span>}
              </Label>
              <textarea
                id="ai-script"
                value={script}
                onChange={(e) => setScript(e.target.value)}
                rows={6}
                placeholder="Paste your full video script here. Include timestamps if you have them, or just the raw script — the AI will figure out the timing from the content."
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-y focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </>
        )}

        <div className="space-y-1.5">
          <Label className="text-sm">Audience countries</Label>
          <div className="flex flex-wrap gap-1.5">
            {CHAT_COUNTRIES.map((c) => {
              const active = countries.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleCountry(c)}
                  className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                    active
                      ? "border-primary bg-primary/15 font-medium text-primary"
                      : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {countries.length === 0
              ? "None selected — chat names will be an international mix. Pick one or more countries to focus the audience."
              : `Chat participants get realistic first names from: ${countries.join(", ")}.`}
          </p>
        </div>

        {transcriptCues ? (
          <p className="text-xs text-muted-foreground">
            An attendee replies right after every sentence you say — {sentenceCount.toLocaleString()} replies for this video,
            each landing a couple of seconds after its sentence ends. Takes a minute or two; keep this tab open.
            Saving replaces the AI chat already on this webinar.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Generates a rolling chat correlated to what's being said, spread across the video
            (~{(() => {
              const span = Math.max(0, durationMin * 60 - 60);
              const n = Math.min(8, Math.max(1, Math.ceil(span / 300)));
              const per = Math.min(50, Math.max(1, Math.round(span / n / 6)));
              return n * per;
            })()} messages for this {durationMin}-minute video).
            For replies timed to every sentence, use the video transcript.
            Saving replaces the AI chat already on this webinar.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={handleGenerate} disabled={busy || !isPro || (!transcriptCues && !script.trim())} className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            <Sparkles className="mr-1.5 h-4 w-4" />
            {busy ? `Generating… ${progress}%` : "Generate chat"}
          </Button>
          {busy && (
            <div className="flex-1 min-w-[140px]">
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-gradient-primary transition-all duration-500" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Almost there — keep this tab open.</p>
            </div>
          )}
        </div>
        </div>
        <Button variant="ghost" size="sm" onClick={handleClearAll} className="text-destructive hover:text-destructive">
          <Trash className="mr-1.5 h-3.5 w-3.5" /> Clear all AI chat
        </Button>
      </div>

      {preview.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">Preview — {preview.length} messages</span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPreview([])}>Discard</Button>
              <Button size="sm" onClick={handleSave} disabled={saving} className="bg-emerald-600 text-white hover:bg-emerald-700">
                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                {saving ? "Saving…" : "Save to webinar"}
              </Button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-border divide-y divide-border">
            {preview.map((m, i) => (
              <div key={i} className="flex items-start gap-3 px-4 py-2.5">
                <span className="mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                  {fmt(m.video_offset_seconds)}
                </span>
                <div>
                  <span className="text-xs font-semibold text-primary">{m.display_name}</span>
                  <p className="text-sm text-foreground">{m.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type Handout = { id: string; label: string; file_path: string; show_at_minutes: number };

function HandoutsSection({ webinarId }: { webinarId: string }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [showAt, setShowAt] = useState(0);

  const { data: handouts } = useQuery({
    queryKey: ["handouts", webinarId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("webinar_handouts" as any)
        .select("id,label,file_path,show_at_minutes")
        .eq("webinar_id", webinarId)
        .order("show_at_minutes", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as Handout[];
    },
  });

  const publicUrl = (path: string) => supabase.storage.from("handouts").getPublicUrl(path).data.publicUrl;

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return toast.error("Max file size is 25 MB.");
    setUploading(true);
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${webinarId}/${crypto.randomUUID()}-${safe}`;
      const { error: upErr } = await supabase.storage.from("handouts").upload(path, file, { upsert: false });
      if (upErr) throw upErr;
      const { error: insErr } = await supabase
        .from("webinar_handouts" as any)
        .insert({ webinar_id: webinarId, label: file.name, file_path: path, show_at_minutes: Math.max(0, Math.round(showAt) || 0) });
      if (insErr) throw insErr;
      toast.success("Handout added.");
      qc.invalidateQueries({ queryKey: ["handouts", webinarId] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  // Per-handout reveal minute, edited in place; only differing values are saved.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  async function saveMinute(h: Handout) {
    const raw = edits[h.id];
    const minutes = Math.max(0, Math.round(Number(raw)) || 0);
    setSavingId(h.id);
    try {
      const { data: updated, error } = await supabase
        .from("webinar_handouts" as any)
        .update({ show_at_minutes: minutes })
        .eq("id", h.id)
        .select("id");
      if (error) throw error;
      if (!updated?.length) throw new Error("Only the webinar's host can change its handouts.");
      toast.success(minutes > 0 ? `"${h.label}" now shows at minute ${minutes}.` : `"${h.label}" is available from the start.`);
      setEdits((e) => { const n = { ...e }; delete n[h.id]; return n; });
      qc.invalidateQueries({ queryKey: ["handouts", webinarId] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingId(null);
    }
  }

  async function remove(h: Handout) {
    if (!confirm(`Remove "${h.label}"?`)) return;
    try {
      await supabase.storage.from("handouts").remove([h.file_path]);
      const { error } = await supabase.from("webinar_handouts" as any).delete().eq("id", h.id);
      if (error) throw error;
      qc.invalidateQueries({ queryKey: ["handouts", webinarId] });
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <FileText className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">Handouts &amp; downloads</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Attach files (slides, PDFs, worksheets) — attendees can download them from the webinar room, revealed at the moment you choose.
      </p>

      <div className="mt-4 space-y-2">
        {(handouts ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No handouts yet.</p>
        ) : (
          (handouts ?? []).map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2">
              <a href={publicUrl(h.file_path)} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 text-sm text-primary hover:underline">
                <FileText className="h-4 w-4 shrink-0" />
                <span className="truncate">{h.label}</span>
              </a>
              <div className="flex shrink-0 items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Show at min
                  <Input
                    type="number"
                    min={0}
                    aria-label={`Minute to show ${h.label}`}
                    value={edits[h.id] ?? String(h.show_at_minutes)}
                    onChange={(e) => setEdits((prev) => ({ ...prev, [h.id]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === "Enter") saveMinute(h); }}
                    className="h-8 w-16 px-2 text-sm"
                  />
                </label>
                <Button
                  size="sm"
                  variant={edits[h.id] !== undefined && Number(edits[h.id]) !== h.show_at_minutes ? "default" : "outline"}
                  className="h-8"
                  onClick={() => saveMinute(h)}
                  disabled={savingId === h.id || edits[h.id] === undefined || Number(edits[h.id]) === h.show_at_minutes}
                >
                  <Save className="mr-1 h-3.5 w-3.5" />
                  {savingId === h.id ? "Saving…" : "Save"}
                </Button>
                <button onClick={() => remove(h)} className="text-muted-foreground hover:text-destructive" aria-label="Remove">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <input ref={fileRef} type="file" className="hidden" onChange={onPick} />
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <Label className="text-xs">Minute for the next file you upload</Label>
          <Input type="number" min={0} value={showAt} onChange={(e) => setShowAt(Math.max(0, Number(e.target.value) || 0))} className="mt-1.5 w-32" />
        </div>
        <Button variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          {uploading ? "Uploading…" : "Add handout"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">To change a file that's already added, edit its minute above and press Save. 0 = available from the start.</p>
    </div>
  );
}

// Host's ad pixels for this webinar (Pro). Saved on the webinar row; the public
// pages load them through get_webinar_pixels, which also checks the plan.
function PixelsSection({ webinarId, isPro, initialMeta, initialTikTok }: { webinarId: string; isPro: boolean; initialMeta: string | null; initialTikTok: string | null }) {
  const qc = useQueryClient();
  const [meta, setMeta] = useState(initialMeta ?? "");
  const [tiktok, setTiktok] = useState(initialTikTok ?? "");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setMeta(initialMeta ?? ""); setTiktok(initialTikTok ?? ""); }, [initialMeta, initialTikTok]);

  const m = meta.trim();
  const t = tiktok.trim().toUpperCase();
  const metaBad = m !== "" && !isMetaPixelId(m);
  const tiktokBad = t !== "" && !isTikTokPixelId(t);
  const dirty = m !== (initialMeta ?? "") || t !== (initialTikTok ?? "");

  async function save() {
    if (metaBad || tiktokBad) return;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from("webinars")
        .update({ meta_pixel_id: m || null, tiktok_pixel_id: t || null } as any)
        .eq("id", webinarId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Only the webinar's host can change its pixels.");
      toast.success(m || t ? "Pixels saved. They're now active on this webinar's pages." : "Pixels removed.");
      qc.invalidateQueries({ queryKey: ["webinar", webinarId] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <Target className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">Ad tracking pixels</h2>
        {!isPro && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
            <Sparkles className="h-3 w-3" /> PRO
          </span>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        Running Facebook, Instagram or TikTok ads to this webinar? Add your pixel so the ad platform sees who registers.{" "}
        <a href="/guides/ad-tracking-pixels.pdf" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          How to set this up <ExternalLink className="h-3 w-3" />
        </a>
        {" · "}
        <a href="https://youtu.be/nbK9Zh50ifg" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          Watch the 2-minute video <Youtube className="h-3 w-3" />
        </a>
      </p>

      {!isPro ? (
        <div className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <Lock className="h-3.5 w-3.5 text-primary" /> Pro feature
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Tracking pixels require Pro.{" "}
            <Link to="/dashboard/billing" className="text-primary underline">Upgrade</Link> to unlock.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="px-meta" className="text-xs">Meta Pixel ID (Facebook / Instagram)</Label>
              <Input id="px-meta" inputMode="numeric" value={meta} onChange={(e) => setMeta(e.target.value)} placeholder="e.g. 1234567890123456" className="mt-1.5" aria-invalid={metaBad} />
              {metaBad && <p className="mt-1 text-xs text-destructive">A Meta Pixel ID is digits only, usually 15 or 16 of them.</p>}
            </div>
            <div>
              <Label htmlFor="px-tiktok" className="text-xs">TikTok Pixel ID</Label>
              <Input id="px-tiktok" value={tiktok} onChange={(e) => setTiktok(e.target.value)} placeholder="e.g. CABC123DEF456GHI789J" className="mt-1.5" aria-invalid={tiktokBad} />
              {tiktokBad && <p className="mt-1 text-xs text-destructive">A TikTok Pixel ID is letters and digits only, about 20 characters.</p>}
            </div>
          </div>
          <Button className="mt-4" size="sm" onClick={save} disabled={saving || !dirty || metaBad || tiktokBad}>
            <Save className="mr-1.5 h-3.5 w-3.5" /> {saving ? "Saving…" : "Save pixels"}
          </Button>
          <div className="mt-4 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
            <div className="font-medium text-foreground">What gets tracked</div>
            <ul className="mt-1.5 list-disc space-y-1 pl-4">
              <li><b>PageView</b> on the registration page, embedded form, webinar room and replay</li>
              <li><b>Lead</b> when someone registers (TikTok: CompleteRegistration)</li>
              <li><b>ViewContent</b> when they enter the webinar room or replay</li>
              <li><b>InitiateCheckout</b> when they click your Pay Now button</li>
            </ul>
            <p className="mt-2">Paste only the ID, not the whole code snippet. Leave a box empty to turn that pixel off.</p>
          </div>
        </>
      )}
    </div>
  );
}

type RegRow = { source?: string | null; utm_campaign?: string | null };

// Where registrations came from, plus a builder for tagged links so hosts can
// tell their ad, bio and WhatsApp links apart.
const LINK_PLACES = [
  { label: "Facebook ad", source: "facebook", medium: "paid" },
  { label: "Instagram ad", source: "instagram", medium: "paid" },
  { label: "Instagram bio", source: "instagram", medium: "bio" },
  { label: "WhatsApp status", source: "whatsapp", medium: "status" },
  { label: "WhatsApp group", source: "whatsapp", medium: "group" },
  { label: "TikTok", source: "tiktok", medium: "social" },
  { label: "Email", source: "email", medium: "email" },
];
function SourcesSection({ registrations, publicUrl }: { registrations: RegRow[]; publicUrl: string }) {
  const [place, setPlace] = useState(0);
  const [campaign, setCampaign] = useState("");
  const tracked = registrations.filter((r) => r.source);
  const untracked = registrations.length - tracked.length;

  // source -> total, with a per-campaign breakdown underneath
  const groups = new Map<string, { total: number; campaigns: Map<string, number> }>();
  for (const r of tracked) {
    const g = groups.get(r.source!) ?? { total: 0, campaigns: new Map<string, number>() };
    g.total++;
    if (r.utm_campaign) g.campaigns.set(r.utm_campaign, (g.campaigns.get(r.utm_campaign) ?? 0) + 1);
    groups.set(r.source!, g);
  }
  const rows = [...groups.entries()].sort((a, b) => b[1].total - a[1].total);
  const max = rows[0]?.[1].total ?? 1;
  const link = taggedLink(publicUrl, LINK_PLACES[place].source, LINK_PLACES[place].medium, campaign);

  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex items-center gap-2">
        <BarChart3 className="h-4 w-4 text-primary" />
        <h2 className="text-base font-semibold">Where registrations came from</h2>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">Share a tracked link in each place, and every registration is labelled with where it came from.</p>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {registrations.length === 0 ? "No registrations yet." : "No sources recorded yet. Registrations from before this feature aren't labelled."}
        </p>
      ) : (
        <div className="space-y-3">
          {rows.map(([name, g]) => (
            <div key={name}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium">{name}</span>
                <span className="tabular-nums text-muted-foreground">{g.total} · {Math.round((g.total / tracked.length) * 100)}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-gradient-primary" style={{ width: `${Math.max(4, (g.total / max) * 100)}%` }} />
              </div>
              {g.campaigns.size > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[...g.campaigns.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
                    <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{c}: {n}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {untracked > 0 && <p className="text-xs text-muted-foreground">{untracked} earlier registration{untracked === 1 ? "" : "s"} not labelled.</p>}
        </div>
      )}

      <div className="mt-5 rounded-lg border border-border bg-muted/30 p-4">
        <div className="text-sm font-medium">Create a tracked link</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="src-place" className="text-xs">Where will you share it?</Label>
            <select id="src-place" value={place} onChange={(e) => setPlace(Number(e.target.value))} className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              {LINK_PLACES.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="src-campaign" className="text-xs">Name for this ad or post (optional)</Label>
            <Input id="src-campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)} placeholder="e.g. october video ad" maxLength={60} className="mt-1.5" />
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-background px-3 py-2 text-xs">{link}</code>
          <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(link); toast.success("Tracked link copied"); }}>
            <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
          </Button>
        </div>
      </div>
    </div>
  );
}

function EmbedSection({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  // Customization — baked into the iframe URL as query params (no server state).
  const [accent, setAccent] = useState("#3b82f6");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [btnLabel, setBtnLabel] = useState("Register for free");
  const [headline, setHeadline] = useState("");
  const [collectPhone, setCollectPhone] = useState(false);

  const base = typeof window !== "undefined" ? `${window.location.origin}/w/${slug}/embed` : `/w/${slug}/embed`;
  const params = new URLSearchParams();
  if (accent.toLowerCase() !== "#3b82f6") params.set("accent", accent.replace(/^#/, ""));
  if (theme !== "light") params.set("theme", theme);
  if (btnLabel.trim() && btnLabel.trim() !== "Register for free") params.set("btn", btnLabel.trim());
  if (headline.trim()) params.set("headline", headline.trim());
  if (collectPhone) params.set("phone", "1");
  const qs = params.toString();
  const embedUrl = base + (qs ? `?${qs}` : "");
  // Starting height (countdown showing); the script below then sizes the frame
  // to the form's real height, which it reports from inside the iframe.
  const height = 410 + (collectPhone ? 66 : 0) + (headline.trim() ? 28 : 0);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  // A gear turns behind the frame until the form arrives, so a slow load never
  // shows as a blank box. The form's card covers it once it paints; the script
  // removes it when the frame loads, and if a page builder strips the script
  // it fades out on its own after 15s. loading="eager" stops WordPress from
  // adding loading="lazy", which holds the form back until it's scrolled to.
  const gear = `<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="${/^#[0-9a-fA-F]{6}$/.test(accent) ? accent : "#3b82f6"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="animation:convo-spin 1.4s linear infinite"><path d="${GEAR_SVG_PATH}"/><circle cx="12" cy="12" r="3"/></svg>`;
  const snippet = `<div style="position:relative;max-width:440px;">\n  <div data-convo-loading style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;animation:convo-fade 0s 15s forwards;">\n    ${gear}\n  </div>\n  <iframe\n    src="${embedUrl}"\n    data-convo-embed\n    loading="eager"\n    width="100%"\n    height="${height}"\n    style="border:none;max-width:440px;display:block;position:relative;"\n    allowtransparency="true"\n  ></iframe>\n</div>\n<style>@keyframes convo-spin{to{transform:rotate(360deg)}}@keyframes convo-fade{to{opacity:0;visibility:hidden}}</style>\n<script>\n(function () {\n  function loaded(f) {\n    var g = f.parentNode && f.parentNode.querySelector("[data-convo-loading]");\n    if (g) g.remove();\n  }\n  document.querySelectorAll("iframe[data-convo-embed]").forEach(function (f) {\n    f.addEventListener("load", function () { loaded(f); });\n  });\n  window.addEventListener("message", function (e) {\n    if (e.origin !== "${origin}" || !e.data || e.data.type !== "convo:embed-height") return;\n    document.querySelectorAll("iframe[data-convo-embed]").forEach(function (f) {\n      if (f.contentWindow === e.source) { f.style.height = e.data.height + "px"; loaded(f); }\n    });\n  });\n})();\n</script>`;

  // The live preview resizes the same way the snippet does on a host's page.
  const [previewHeight, setPreviewHeight] = useState<number | null>(null);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === "convo:embed-height" && e.data.slug === slug) setPreviewHeight(e.data.height);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [slug]);

  async function copy() {
    await navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="mt-6 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
      <div className="mb-2 flex items-center gap-2">
        <Code2 className="h-5 w-5 text-primary" />
        <h2 className="text-lg font-semibold">Embed form</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Paste this snippet anywhere on your sales page — Webflow, Framer, WordPress, or raw HTML. Customize it to match your brand.
        It sizes itself to fit the form, so there's never a scrollbar inside it.
      </p>

      {/* Customization controls */}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div>
              <Label className="text-xs">Accent color</Label>
              <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)}
                className="mt-1.5 block h-9 w-14 cursor-pointer rounded border border-input bg-background" />
            </div>
            <div className="flex-1">
              <Label className="text-xs">Theme</Label>
              <select value={theme} onChange={(e) => setTheme(e.target.value as "light" | "dark")}
                className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>
          <div>
            <Label className="text-xs">Button label</Label>
            <Input className="mt-1.5" value={btnLabel} maxLength={40} onChange={(e) => setBtnLabel(e.target.value)} placeholder="Register for free" />
          </div>
          <div>
            <Label className="text-xs">Headline (optional)</Label>
            <Input className="mt-1.5" value={headline} maxLength={120} onChange={(e) => setHeadline(e.target.value)} placeholder="Save your seat" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={collectPhone} onChange={(e) => setCollectPhone(e.target.checked)} className="h-4 w-4" />
            Collect phone / WhatsApp
          </label>
        </div>

        {/* Live preview */}
        <div>
          <Label className="text-xs">Live preview</Label>
          <div className="relative mt-1.5 grid place-items-center rounded-lg border border-border bg-muted/40 p-2" style={{ minHeight: 300 }}>
            {/* Behind the frame, like the snippet's gear: the form covers it once it loads. */}
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <GearSpinner color={accent} label="Loading form" />
            </div>
            <iframe key={embedUrl} src={embedUrl} title="Embed preview" width="100%" height={previewHeight ?? height}
              style={{ border: "none", maxWidth: 440, display: "block", position: "relative" }} />
          </div>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-muted">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-xs text-muted-foreground">iframe embed code</span>
          <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={copy}>
            <Copy className="h-3.5 w-3.5" />
            {copied ? "Copied!" : "Copy"}
          </Button>
        </div>
        <pre className="overflow-x-auto p-4 text-xs leading-relaxed text-foreground">{snippet}</pre>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <a href={embedUrl} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm">
            <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open preview
          </Button>
        </a>
        <span className="text-xs text-muted-foreground">Copy the snippet once it looks right.</span>
      </div>
    </div>
  );
}

// ---------- Showings tab ----------

type Occ = { id: string; starts_at: string; ends_at: string; status: string };


// "TONIGHT" / "TODAY" for today's showings, then the weekday, in the webinar's time zone.
function dayLabel(iso: string, tz: string) {
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...o }).format(d);
  const d = new Date(iso);
  const sameDay = fmt(d, { dateStyle: "short" }) === fmt(new Date(), { dateStyle: "short" });
  if (sameDay) return Number(fmt(d, { hour: "numeric", hourCycle: "h23" })) >= 17 ? "TONIGHT" : "TODAY";
  const days = (d.getTime() - Date.now()) / 86_400_000;
  return days < 6.5 ? fmt(d, { weekday: "short" }).toUpperCase() : fmt(d, { day: "numeric", month: "short" }).toUpperCase();
}

function WeekStrip({ webinar, registrations }: { webinar: any; registrations: any[] }) {
  const tz: string = webinar.timezone || "Africa/Lagos";
  const { data: occs } = useQuery({
    queryKey: ["week-strip", webinar.id],
    enabled: !!webinar.is_automated,
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id,starts_at,ends_at,status")
        .eq("webinar_id", webinar.id)
        .in("status", ["live", "scheduled"])
        .gte("ends_at", new Date().toISOString())
        .order("starts_at", { ascending: true })
        .limit(7);
      return (data ?? []) as Occ[];
    },
    refetchInterval: 30_000,
  });
  const perOcc = new Map<string, number>();
  for (const r of registrations) if (r.occurrence_id) perOcc.set(r.occurrence_id, (perOcc.get(r.occurrence_id) ?? 0) + 1);

  const items: (Occ & { count: number })[] = webinar.is_automated
    ? (occs ?? []).map((o) => ({ ...o, count: perOcc.get(o.id) ?? 0 }))
    : webinar.scheduled_at
      ? [{ id: "single", starts_at: webinar.scheduled_at, ends_at: webinar.scheduled_at, status: webinar.status === "live" ? "live" : "scheduled", count: registrations.length }]
      : [];

  if (!items.length) {
    return (
      <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
        {webinar.is_automated ? "No upcoming showings. Check the schedule in Edit." : "No date set yet. Pick one in Edit."}
      </p>
    );
  }
  const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <div className="relative w-max min-w-full">
        <div className="absolute left-0 right-0 top-[7px] h-0.5 rounded-full bg-primary/70" />
        <div className="flex gap-3">
          {items.map((o) => {
            const live = o.status === "live";
            return (
              <div key={o.id} className="flex w-[148px] shrink-0 flex-col items-center gap-3 md:w-auto md:min-w-[148px] md:flex-1">
                <span className={`relative z-10 h-4 w-4 rounded-full border-2 ${live ? "border-primary bg-primary ring-4 ring-primary/25" : "border-background bg-muted-foreground/70"}`} />
                <div className={`w-full rounded-2xl border p-4 ${live ? "border-primary/50 bg-primary/5" : "border-border bg-card/70"}`}>
                  <div className="font-mono text-[11px] font-semibold tracking-[0.18em] text-muted-foreground">{dayLabel(o.starts_at, tz)}</div>
                  <div className="mt-2 text-2xl font-bold tracking-tight">{time(o.starts_at)}</div>
                  {live ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-block rounded-full bg-live px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-[0.15em] text-live-foreground">● LIVE</span>
                      {o.id !== "single" && (
                        <Link
                          to="/dashboard/webinars/$id/live"
                          params={{ id: webinar.id }}
                          search={{ occ: o.id }}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/50 px-2.5 py-0.5 text-xs font-semibold text-primary hover:bg-primary/10"
                        >
                          <Radio className="h-3 w-3" /> Watch
                        </Link>
                      )}
                    </div>
                  ) : (
                    <div className="mt-1.5 text-sm text-muted-foreground">{o.count} registered</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// What attendees get around each showing. These run for every webinar; the
// labels say so, and link to where each is managed.
function StatusPills({ webinar, onTab }: { webinar: any; onTab: (t: Tab) => void }) {
  const { data: templates } = useQuery({
    queryKey: ["host-templates-summary", webinar.host_id],
    queryFn: async () => {
      const { data } = await supabase.from("email_templates" as any).select("enabled,trigger").eq("host_id", webinar.host_id);
      return (data ?? []) as unknown as { enabled: boolean; trigger: string }[];
    },
  });
  const reminders = templates?.length ? templates.filter((t) => t.enabled).length : null;
  const hasReplay = !!(webinar.mux_playback_id || webinar.youtube_url);
  const pill = (on: boolean, label: string, detail: string, action?: () => void) => (
    <button
      type="button"
      onClick={action}
      disabled={!action}
      className="flex items-center gap-3 rounded-full border border-border bg-card/70 py-2 pl-2 pr-4 text-left transition enabled:hover:border-primary/50"
    >
      <span className={`grid h-6 w-10 place-items-center rounded-full ${on ? "bg-primary" : "bg-muted"}`}>
        <span className={`h-4 w-4 rounded-full bg-white transition ${on ? "translate-x-2" : "-translate-x-2"}`} />
      </span>
      <span className="text-sm font-medium">{label}</span>
      <span className="text-xs text-muted-foreground">{detail}</span>
    </button>
  );
  return (
    <div className="flex flex-wrap gap-3">
      {pill(true, "Countdown + LIVE badge", "Always on")}
      {pill(reminders !== 0, "Reminder emails", reminders == null ? "On" : `${reminders} on`, () => onTab("emails"))}
      {pill(hasReplay, "Replays for no-shows", hasReplay ? "On" : "Add a video", () => onTab("room"))}
    </div>
  );
}

// Every showing that's live right now. A long video on a tight daily schedule
// overlaps (an 82-min video every 30 min = up to three at once), so each gets
// its own bar and its own Watch button.
function NowPlayingList({ webinar }: { webinar: any }) {
  const { data: live } = useQuery({
    queryKey: ["live-occs", webinar.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id,starts_at,ends_at,status")
        .eq("webinar_id", webinar.id)
        .eq("status", "live")
        .order("starts_at", { ascending: true });
      return (data ?? []) as Occ[];
    },
    refetchInterval: 15_000,
  });
  if (!live?.length) return null;
  const tz: string = webinar.timezone || "Africa/Lagos";
  const time = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  return (
    <div className="space-y-3">
      {live.map((o) => (
        <NowPlaying
          key={o.id}
          occ={o}
          label={live.length > 1 ? `${time(o.starts_at)} showing` : "Now playing"}
          webinarId={webinar.id}
          durationMin={webinar.duration_min}
          payMin={webinar.pay_button_url ? webinar.pay_button_auto_minutes ?? null : null}
          payLabel={webinar.pay_button_label || "Pay Now"}
        />
      ))}
    </div>
  );
}

// Host-only: where a live showing is, with the Pay Now moment marked.
function NowPlaying({ occ, label, webinarId, durationMin, payMin, payLabel }: { occ: Occ; label: string; webinarId: string; durationMin: number; payMin: number | null; payLabel: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(iv); }, []);
  const total = durationMin * 60;
  const pos = Math.min(total, Math.max(0, (now - new Date(occ.starts_at).getTime()) / 1000));
  const pct = total ? pos / total : 0;
  const payPct = payMin != null && payMin * 60 < total ? (payMin * 60) / total : null;
  const clock = (s: number) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
  };
  return (
    <div className="rounded-2xl border border-primary/40 bg-primary/5 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="rounded-full bg-live px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.15em] text-live-foreground">● LIVE</span>
        <span className="text-sm font-semibold">{label}</span>
        <span className="ml-auto hidden font-mono text-xs text-muted-foreground sm:inline">Only you see this</span>
        <Link
          to="/dashboard/webinars/$id/live"
          params={{ id: webinarId }}
          search={{ occ: occ.id }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:opacity-90 sm:ml-2"
        >
          <Radio className="h-3.5 w-3.5" /> Watch
        </Link>
      </div>
      {payPct != null && (
        <div className="relative mb-1.5 h-4 font-mono text-[11px] tracking-wider text-foreground/80">
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${Math.min(0.88, Math.max(0.12, payPct)) * 100}%` }}>
            {payLabel.toUpperCase()} · {clock(payMin! * 60)}
          </span>
        </div>
      )}
      <div className="relative h-1.5 rounded-full bg-muted">
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${pct * 100}%` }} />
        {payPct != null && <div className="absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded bg-foreground/60" style={{ left: `${payPct * 100}%` }} />}
        <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-4 ring-primary/25" style={{ left: `${pct * 100}%` }} />
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] tabular-nums tracking-wider text-muted-foreground">
        <span>{clock(pos)}</span>
        <span>{clock(total)}</span>
      </div>
    </div>
  );
}

// ---------- Comments tab ----------

type ChatRow = { id: number; display_name: string; body: string; created_at: string; user_id: string | null; video_offset_seconds: number | null; reply_to_id: number | null; hidden_from_replay?: boolean | null };

// Real attendee comments (not AI chat, not the host) and the host's replies.
function useComments(webinarId: string, hostId: string) {
  return useQuery({
    queryKey: ["comments", webinarId],
    queryFn: async () => {
      const { data } = await supabase
        .from("chat_messages")
        // "*": works before and after hidden_from_replay is added.
        .select("*")
        .eq("webinar_id", webinarId)
        .eq("is_ai" as any, false)
        .order("created_at", { ascending: false })
        .limit(1000);
      const rows = (data ?? []) as unknown as ChatRow[];
      const replies = new Map<number, ChatRow[]>();
      for (const r of rows) {
        if (r.reply_to_id != null && r.user_id === hostId) replies.set(r.reply_to_id, [...(replies.get(r.reply_to_id) ?? []), r]);
      }
      const comments = rows.filter((r) => r.user_id !== hostId);
      return { comments, replies, unanswered: comments.filter((c) => !replies.has(c.id)).length };
    },
    refetchInterval: 30_000,
  });
}

function UnansweredBadge({ webinarId, hostId }: { webinarId: string; hostId: string }) {
  const { data } = useComments(webinarId, hostId);
  if (!data?.unanswered) return null;
  return <span className="rounded-full bg-primary px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-primary-foreground">{data.unanswered}</span>;
}

const videoClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function CommentsInbox({ webinar, canReply, canModerate }: { webinar: any; canReply: boolean; canModerate: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useComments(webinar.id, webinar.host_id);
  const [filter, setFilter] = useState<"unanswered" | "all">("unanswered");
  const [openId, setOpenId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const list = (data?.comments ?? []).filter((c) => filter === "all" || !data?.replies.has(c.id));
  const [hiding, setHiding] = useState<number | null>(null);

  // Hidden comments stay here but stop replaying in later showings.
  async function setHidden(c: ChatRow, hidden: boolean) {
    setHiding(c.id);
    const { error } = await supabase.rpc("set_chat_hidden_from_replay" as any, { _message_id: c.id, _hidden: hidden });
    setHiding(null);
    if (error) return toast.error(error.message || "Couldn't change that comment.");
    toast.success(hidden ? "Hidden from replays. It won't show in later showings." : "It shows in replays again.");
    qc.invalidateQueries({ queryKey: ["comments", webinar.id] });
  }

  async function sendReply(c: ChatRow) {
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    const { data: u } = await supabase.auth.getUser();
    const name = (u.user?.user_metadata?.display_name as string | undefined) || u.user?.email?.split("@")[0] || "Host";
    // Placed just after the comment in the video, so later showings replay the
    // question and the answer together.
    const { error } = await supabase.rpc("post_chat_message" as any, {
      _webinar_id: webinar.id,
      _display_name: name.slice(0, 60),
      _body: body.slice(0, 500),
      _video_offset_seconds: c.video_offset_seconds != null ? c.video_offset_seconds + 15 : null,
      _join_token: null,
      _reply_to_id: c.id,
    });
    setSending(false);
    if (error) return toast.error(error.message || "Reply didn't send.");
    setDraft("");
    setOpenId(null);
    toast.success("Reply posted. It shows in the chat right after their comment.");
    qc.invalidateQueries({ queryKey: ["comments", webinar.id] });
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Comments</h2>
          <p className="text-sm text-muted-foreground">
            What real attendees typed in the chat, from every showing. Your reply appears in the chat right after their comment, in open rooms and in later showings.
          </p>
        </div>
        <div className="flex gap-1 rounded-full border border-border p-1 text-sm">
          {(["unanswered", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 ${filter === f ? "bg-primary/15 font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {f === "unanswered" ? `Unanswered${data?.unanswered ? ` · ${data.unanswered}` : ""}` : "All"}
            </button>
          ))}
        </div>
      </div>
      {!canReply && (
        <p className="rounded-xl border border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">Only the webinar's host can reply.</p>
      )}
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading comments…</p>
      ) : list.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          {filter === "unanswered" && data?.comments.length ? "You've answered every comment." : "No comments from attendees yet."}
        </p>
      ) : (
        <ul className="space-y-3">
          {list.map((c) => {
            const answers = data?.replies.get(c.id) ?? [];
            return (
              <li key={c.id} className="rounded-2xl border border-border bg-card/70 p-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold">{c.display_name}</span>
                  <span className="font-mono text-[11px] tracking-wider text-muted-foreground">
                    {c.video_offset_seconds != null ? `AT ${videoClock(c.video_offset_seconds)} · ` : ""}
                    {new Date(c.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: webinar.timezone || "Africa/Lagos" }).toUpperCase()}
                  </span>
                  {!answers.length && !c.hidden_from_replay && <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">Needs reply</span>}
                  {c.hidden_from_replay && <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"><EyeOff className="h-3 w-3" /> Hidden from replays</span>}
                </div>
                <p className={`mt-1 whitespace-pre-wrap break-words text-[15px] ${c.hidden_from_replay ? "text-muted-foreground line-through decoration-muted-foreground/40" : ""}`}>{c.body}</p>
                {answers.map((a) => (
                  <div key={a.id} className="mt-3 flex items-start gap-2 border-l-2 border-amber-400/60 pl-3 text-sm">
                    <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <div><span className="font-medium text-amber-400">{a.display_name}</span> <span className="text-foreground">{a.body}</span></div>
                  </div>
                ))}
                {canReply && (openId === c.id ? (
                  <div className="mt-3 space-y-2">
                    <textarea
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      maxLength={500}
                      rows={2}
                      placeholder={`Reply to ${c.display_name}…`}
                      className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => sendReply(c)} disabled={sending || !draft.trim()}>{sending ? "Sending…" : "Send reply"}</Button>
                      <Button size="sm" variant="ghost" onClick={() => { setOpenId(null); setDraft(""); }}>Cancel</Button>
                    </div>
                  </div>
                ) : null)}
                {openId !== c.id && (canReply || canModerate) && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                    {canReply && (
                      <button type="button" onClick={() => { setOpenId(c.id); setDraft(""); }} className="text-sm font-medium text-primary hover:underline">
                        {answers.length ? "Reply again" : "Reply"}
                      </button>
                    )}
                    {canModerate && (
                      <button type="button" disabled={hiding === c.id} onClick={() => setHidden(c, !c.hidden_from_replay)} className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50">
                        {c.hidden_from_replay ? <><Eye className="h-3.5 w-3.5" /> Show in replays</> : <><EyeOff className="h-3.5 w-3.5" /> Hide from replays</>}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---------- Emails tab ----------

function EmailsOverview({ webinarId }: { webinarId: string }) {
  const { data: jobs } = useQuery({
    queryKey: ["webinar-email-jobs", webinarId],
    queryFn: async () => {
      const { data } = await supabase.from("email_jobs").select("kind,send_at,sent_at,error,attempts").eq("webinar_id", webinarId).order("send_at", { ascending: false }).limit(1000);
      return (data ?? []) as { kind: string; send_at: string; sent_at: string | null; error: string | null; attempts: number }[];
    },
    refetchInterval: 60_000,
  });
  const byKind = new Map<string, { sent: number; queued: number; failed: number }>();
  for (const j of jobs ?? []) {
    const k = byKind.get(j.kind) ?? { sent: 0, queued: 0, failed: 0 };
    if (j.sent_at) k.sent++; else if (emailGaveUp(j)) k.failed++; else k.queued++;
    byKind.set(j.kind, k);
  }
  const label = (k: string) => k.startsWith("custom_") ? k.replace(/^custom_/, "").replace(/_[a-z0-9]+$/, "").replace(/_/g, " ") : k.replace(/_/g, " ");
  const totalFailed = [...byKind.values()].reduce((n, v) => n + v.failed, 0);
  const qc = useQueryClient();
  const retry = useServerFn(retryFailedEmails);
  const retryFailed = useMutation({
    mutationFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return retry({ data: { webinarId, accessToken } });
    },
    onSuccess: ({ requeued, skipped }) => {
      const skippedNote = skipped ? ` ${skipped} skipped because their session already started.` : "";
      toast.success(`${requeued} email${requeued === 1 ? "" : "s"} queued again. They go out within a minute.${skippedNote}`);
      qc.invalidateQueries({ queryKey: ["webinar-email-jobs", webinarId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't retry the emails."),
  });
  return (
    <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Emails for this webinar</h2>
        <div className="flex flex-wrap gap-2">
          {totalFailed > 0 && (
            <Button variant="outline" size="sm" onClick={() => retryFailed.mutate()} disabled={retryFailed.isPending}>
              <RotateCw className="mr-1 h-3.5 w-3.5" /> {retryFailed.isPending ? "Retrying…" : `Retry ${totalFailed} failed`}
            </Button>
          )}
          <Link to="/dashboard/emails"><Button variant="outline" size="sm"><Pencil className="mr-1 h-3.5 w-3.5" /> Edit emails or send one</Button></Link>
        </div>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">Confirmation, reminders and follow-ups go out on their own for every registrant. Edit the wording and timing on the Emails page.</p>
      {!byKind.size ? (
        <p className="text-sm text-muted-foreground">No emails yet. They start when someone registers.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-2 font-medium">Email</th><th className="pb-2 text-right font-medium">Sent</th><th className="pb-2 text-right font-medium">Waiting</th><th className="pb-2 text-right font-medium">Failed</th></tr></thead>
            <tbody className="divide-y divide-border">
              {[...byKind.entries()].map(([k, v]) => (
                <tr key={k}><td className="py-2 capitalize">{label(k)}</td><td className="py-2 text-right tabular-nums">{v.sent}</td><td className="py-2 text-right tabular-nums">{v.queued}</td><td className={`py-2 text-right tabular-nums ${v.failed ? "text-destructive" : ""}`}>{v.failed}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function WebinarDetail() {
  const { id } = Route.useParams();
  const { tab = "showings" } = Route.useSearch();
  const navigate = useNavigate();
  const setTab = (t: Tab) => navigate({ to: "/dashboard/webinars/$id", params: { id }, search: t === "showings" ? {} : { tab: t }, replace: true });
  const matchRoute = useMatchRoute();
  const qc = useQueryClient();
  const { isPro: ownPro } = useUserPlan();
  const { user } = useAuth();
  const { isAdmin } = useIsAdmin();
  const adminEnd = useServerFn(adminEndWebinarSession);
  const adminDelete = useServerFn(adminDeleteWebinar);

  const isNested =
    !!matchRoute({ to: "/dashboard/webinars/$id/live", params: { id } }) ||
    !!matchRoute({ to: "/dashboard/webinars/$id/edit", params: { id } });

  const { data: webinar, isLoading, isError } = useQuery({
    queryKey: ["webinar", id],
    enabled: !isNested,
    queryFn: async () => {
      // No host_id filter: RLS decides visibility, so a host sees their own and
      // an admin can view any (non-draft) webinar. maybeSingle avoids throwing
      // on no-row (which would leave the page stuck on "Loading…").
      const { data, error } = await supabase
        .from("webinars")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: registrations } = useQuery({
    queryKey: ["registrations", id],
    enabled: !isNested,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("registrations")
        .select("*")
        .eq("webinar_id", id)
        .order("registered_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: nextOccurrence } = useQuery({
    queryKey: ["next-occ-host", id],
    enabled: !isNested && !!(webinar as any)?.is_automated,
    queryFn: async () => {
      // A live occurrence's starts_at is necessarily in the past once it's actually
      // live, so a blanket starts_at >= now() filter would drop it the moment it
      // goes live. Match either a live occurrence (any starts_at) or a future scheduled one.
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id, starts_at, status")
        .eq("webinar_id", id)
        .or(`status.eq.live,and(status.eq.scheduled,starts_at.gte.${new Date().toISOString()})`)
        .order("starts_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      return data as { id: string; starts_at: string; status: string } | null;
    },
    refetchInterval: 15000,
  });

  const canGoLive = (webinar as any)?.is_automated ? nextOccurrence?.status === "live" : true;

  const endSession = useMutation({
    mutationFn: async () => {
      if (isAdmin && webinar && webinar.host_id !== user?.id) {
        const { data: sess } = await supabase.auth.getSession();
        await adminEnd({ data: { accessToken: sess.session?.access_token ?? "", webinarId: id } });
        return;
      }
      if (!nextOccurrence) return;
      const { error } = await supabase.rpc("end_occurrence" as any, { _occurrence_id: nextOccurrence.id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Session ended.");
      qc.invalidateQueries({ queryKey: ["next-occ-host", id] });
      qc.invalidateQueries({ queryKey: ["webinar", id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [payUrl, setPayUrl] = useState("");
  const [payLabel, setPayLabel] = useState("Pay Now");
  const [payAutoMin, setPayAutoMin] = useState("");
  const [offerTitle, setOfferTitle] = useState("");
  const [offerNote, setOfferNote] = useState("");

  // Simulated viewers (paid boost)
  const buyViewers = useServerFn(initializeViewerBoostCheckout);
  const verifyBoost = useServerFn(verifyViewerBoost);
  const [boostQty, setBoostQty] = useState(100);
  const [boostBusy, setBoostBusy] = useState(false);
  // Boosts run 30 days each; list the ones still running with their end dates.
  const { data: activeBoosts } = useQuery({
    queryKey: ["viewer-boosts", id],
    queryFn: async () => {
      const { data } = await supabase
        .from("viewer_boosts" as any)
        .select("id,quantity,expires_at,source")
        .eq("webinar_id", id)
        .gt("expires_at", new Date().toISOString())
        .order("expires_at", { ascending: true });
      return (data ?? []) as unknown as { id: string; quantity: number; expires_at: string; source: string }[];
    },
    refetchInterval: 60_000,
  });

  async function handleBuyViewers() {
    setBoostBusy(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const qty = Math.max(100, Math.round((boostQty || 0) / 100) * 100);
      const { authorizationUrl } = await buyViewers({
        data: {
          accessToken,
          webinarId: id,
          quantity: qty,
          callbackUrl: `${window.location.origin}/dashboard/webinars/${id}?tab=room&boost=success`,
        },
      });
      window.location.href = authorizationUrl;
    } catch (err) {
      toast.error((err as Error).message);
      setBoostBusy(false);
    }
  }

  // After returning from Paystack, verify the payment directly (don't depend on
  // the webhook) and credit the viewers, then refresh the count.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (!sp.has("boost")) return;
    const reference = sp.get("reference") || sp.get("trxref");
    // Clean the query string so a refresh doesn't re-run this.
    window.history.replaceState({}, "", `${window.location.pathname}?tab=room`);
    (async () => {
      try {
        const sess = await supabase.auth.getSession();
        const accessToken = sess.data.session?.access_token;
        if (accessToken && reference) {
          const r = await verifyBoost({ data: { accessToken, reference } });
          if (r.credited) {
            toast.success(`Payment confirmed — ${r.quantity} viewers added for 30 days.`);
          } else {
            toast.error("We couldn't confirm that payment yet. If you were charged, it'll update shortly.");
          }
        }
      } catch {
        toast.error("Could not verify the payment. If you were charged, refresh in a minute.");
      } finally {
        // Refresh a few times to catch the webhook too.
        let n = 0;
        const iv = setInterval(() => {
          qc.invalidateQueries({ queryKey: ["webinar", id] });
          qc.invalidateQueries({ queryKey: ["viewer-boosts", id] });
          if (++n >= 5) clearInterval(iv);
        }, 2000);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ytDuration = useServerFn(fetchYouTubeDuration);

  useEffect(() => {
    setYoutubeUrl(webinar?.youtube_url ?? "");
  }, [webinar?.youtube_url]);

  useEffect(() => {
    const w = webinar as any;
    setPayUrl(w?.pay_button_url ?? "");
    setPayLabel(w?.pay_button_label ?? "Pay Now");
    setPayAutoMin(w?.pay_button_auto_minutes?.toString() ?? "");
    setOfferTitle(w?.pay_offer_title ?? "");
    setOfferNote(w?.pay_offer_note ?? "");
  }, [webinar]);

  const saveYoutube = useMutation({
    mutationFn: async (value: string): Promise<number | null> => {
      const v = value.trim() || null;
      if (v && !parseYouTubeId(v)) throw new Error("Invalid YouTube URL");

      // Auto-detect the video's real length so duration_min matches (drives chat
      // timing, replay, and pay-button auto-show). Live/premiere URLs return
      // null — we leave the existing duration alone in that case.
      let detectedMin: number | null = null;
      if (v) {
        try {
          const accessToken = (await supabase.auth.getSession()).data.session?.access_token ?? "";
          const { seconds } = await ytDuration({ data: { url: v, accessToken } });
          if (seconds && seconds > 0) detectedMin = Math.max(1, Math.round(seconds / 60));
        } catch { /* non-fatal — save the URL without touching duration */ }
      }

      const update: TablesUpdate<"webinars"> = { youtube_url: v };
      if (detectedMin != null) update.duration_min = detectedMin;
      const { error } = await supabase.from("webinars").update(update).eq("id", id);
      if (error) throw error;
      return detectedMin;
    },
    onSuccess: (detectedMin) => {
      toast.success(
        detectedMin != null
          ? `Saved — duration set to ${detectedMin} min from the video`
          : "Saved",
      );
      qc.invalidateQueries({ queryKey: ["webinar", id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const savePayButton = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("webinars")
        .update({
          pay_button_url: payUrl.trim() ? (/^https?:\/\//i.test(payUrl.trim()) ? payUrl.trim() : `https://${payUrl.trim()}`) : null,
          pay_button_label: payLabel.trim() || "Pay Now",
          pay_button_auto_minutes: payAutoMin ? parseInt(payAutoMin, 10) : null,
          pay_offer_title: offerTitle.trim() || null,
          pay_offer_note: offerNote.trim() || null,
        } as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["webinar", id] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isNested) return <Outlet />;

  if (isLoading) {
    return <div className="p-10 text-center text-muted-foreground">Loading…</div>;
  }

  if (isError || !webinar) {
    return (
      <div className="mx-auto max-w-md p-10 text-center">
        <h1 className="text-lg font-semibold">Webinar not found</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          It may have been deleted, or you don't have access to it.
        </p>
        <Link to="/dashboard" className="mt-4 inline-block text-sm text-primary underline">Back to webinars</Link>
      </div>
    );
  }

  // An admin can edit any host's webinar. Their own plan doesn't lock the
  // tools: the server and database check the host's plan where it matters.
  const editingAsAdmin = isAdmin && webinar.host_id !== user?.id;
  const isPro = ownPro || editingAsAdmin;

  const publicUrl = `${window.location.origin}/w/${webinar.slug}`;
  // Recurring webinars are a Pro feature. Grandfathered free hosts keep their
  // existing automated webinar but can't ADD a video to it without upgrading.
  const videoLocked = !!(webinar as any).is_automated && !isPro;

  async function copyUrl() {
    await navigator.clipboard.writeText(publicUrl);
    toast.success("Registration link copied");
  }

  async function handleDelete() {
    if (!confirm("Delete this webinar? This cannot be undone.")) return;
    if (isAdmin && webinar && webinar.host_id !== user?.id) {
      try {
        const { data: sess } = await supabase.auth.getSession();
        await adminDelete({ data: { accessToken: sess.session?.access_token ?? "", webinarId: id } });
      } catch (err) {
        return toast.error((err as Error).message);
      }
      toast.success("Webinar deleted. The host has been notified.");
      navigate({ to: "/dashboard/admin" });
      return;
    }
    // .select() so a delete that RLS silently skips is reported, not "deleted".
    const { data: gone, error } = await supabase.from("webinars").delete().eq("id", id).select("id");
    if (error) return toast.error(error.message);
    if (!gone?.length) return toast.error("You can only delete your own webinars.");
    toast.success("Webinar deleted");
    navigate({ to: "/dashboard" });
  }

  function exportRegistrationsCsv() {
    if (!webinar) return;
    if (!isPro) {
      toast.error("Exporting your registrant list is a Pro feature. Upgrade to unlock it.");
      return;
    }
    const rows = registrations ?? [];
    if (!rows.length) return toast.error("No registrations to export yet.");
    // CSV-escape: wrap in quotes and double any inner quotes.
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Name", "Email", "Phone", "Registered At", "Source", "Medium", "Campaign", "Content"];
    const lines = rows.map((r: any) =>
      [r.name ?? "", r.email ?? "", r.phone ?? "", new Date(r.registered_at).toISOString(), r.source ?? "", r.utm_medium ?? "", r.utm_campaign ?? "", r.utm_content ?? ""].map(esc).join(","),
    );
    // Prepend BOM so Excel opens UTF-8 (accented names) correctly.
    const csv = "﻿" + [header.map(esc).join(","), ...lines].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${webinar.slug}-registrations.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${rows.length} registrant${rows.length === 1 ? "" : "s"}.`);
  }

  const thumb = thumbnailUrl(webinar);
  const liveOcc = (webinar as any).is_automated && nextOccurrence?.status === "live" ? (nextOccurrence as unknown as Occ) : null;
  const navItems: { key: Tab; label: string; count?: number }[] = [
    { key: "showings", label: "Showings" },
    { key: "room", label: "Room" },
    { key: "comments", label: "Comments" },
    { key: "registrants", label: "Registrants", count: registrations?.length ?? 0 },
    { key: "emails", label: "Emails" },
    { key: "handouts", label: "Handouts" },
    { key: "promote", label: "Promote" },
  ];

  return (
    <div className="w-full p-4 font-display md:p-6 xl:p-8">
      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        {/* Sub-navigation: a column on desktop, a scrolling row on phones */}
        <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-6 lg:mx-0 lg:flex-col lg:self-start lg:px-0" aria-label="Webinar sections">
          <Link to="/dashboard" className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground">
            <ArrowLeft className="h-4 w-4" /> Webinars
          </Link>
          {navItems.map((n) => (
            <button
              key={n.key}
              type="button"
              onClick={() => setTab(n.key)}
              aria-current={tab === n.key ? "page" : undefined}
              className={`flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${tab === n.key ? "bg-primary/15 font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"}`}
            >
              {n.label}
              {n.count != null && <span className="font-mono text-xs text-muted-foreground">{n.count.toLocaleString()}</span>}
              {n.key === "comments" && <UnansweredBadge webinarId={webinar.id} hostId={webinar.host_id} />}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-6">
          {editingAsAdmin && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
              <span className="font-semibold">Admin access.</span> This is another host's webinar. Changes you make here save to their account.
            </div>
          )}
          <AutomationPauseNotice webinar={webinar} />
          {/* Header: thumbnail, title, schedule line, actions */}
          <div className="flex flex-wrap items-start gap-5">
            <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl border border-border bg-muted sm:w-56">
              {thumb ? (
                <img src={thumb} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full place-items-center bg-gradient-primary/20 text-xs text-muted-foreground">No video yet</div>
              )}
              {liveOcc && <span className="absolute left-2 top-2 rounded-full bg-live px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.15em] text-live-foreground">● LIVE</span>}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{webinar.title}</h1>
              <p className="mt-2 font-mono text-xs tracking-[0.16em] text-muted-foreground">
                {webinar.duration_min} MIN · {scheduleLine(webinar)}
              </p>
              <div className="mt-4">
                <div className="flex flex-wrap gap-2">
                  <Link to="/dashboard/webinars/$id/edit" params={{ id }}>
                    <Button variant="outline" size="sm"><Pencil className="mr-1 h-3.5 w-3.5" /> Edit</Button>
                  </Link>
                  <Button variant="outline" size="sm" onClick={handleDelete}>
                    <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                  </Button>
                  <ShareButton url={publicUrl} title={webinar.title} text={`Join my webinar: ${webinar.title}`} />
                  {((webinar as any)?.mux_playback_id || (webinar as any)?.youtube_url) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(`${window.location.origin}/w/${webinar.slug}/replay`);
                        toast.success("Replay link copied — registrants get their personal link by email");
                      }}
                    >
                      <Film className="mr-1 h-3.5 w-3.5" /> Copy replay link
                    </Button>
                  )}
                  {(((webinar as any)?.is_automated && nextOccurrence?.status === "live") ||
                    (isAdmin && webinar.host_id !== user?.id && webinar.status === "live")) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { if (confirm("End this live session now?")) endSession.mutate(); }}
                      disabled={endSession.isPending}
                    >
                      {endSession.isPending ? "Ending…" : "End session"}
                    </Button>
                  )}
                  {canGoLive ? (
                    <Link to="/dashboard/webinars/$id/live" params={{ id }}>
                      <Button size="sm" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
                        <Radio className="mr-1 h-3.5 w-3.5" /> Go live
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      size="sm"
                      disabled
                      title="This webinar isn't live yet — wait for the scheduled session to start."
                      className="bg-gradient-primary text-primary-foreground shadow-glow"
                    >
                      <Radio className="mr-1 h-3.5 w-3.5" /> Go live
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {tab === "showings" && (
            <>
              {liveOcc && <NowPlayingList webinar={webinar} />}
              <section className="space-y-4">
                <h2 className="font-mono text-xs font-semibold tracking-[0.18em] text-muted-foreground">
                  {(webinar as any).is_automated ? "NEXT SHOWINGS" : "SHOWING"}
                </h2>
                <WeekStrip webinar={webinar} registrations={registrations ?? []} />
              </section>
              <StatusPills webinar={webinar} onTab={setTab} />
          {/* Description */}
          {webinar.description && (
            <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
              <h2 className="mb-2 text-base font-semibold">Description</h2>
              <p className="whitespace-pre-line text-xs text-muted-foreground">{webinar.description}</p>
            </div>
          )}
            </>
          )}

          {tab === "room" && (
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="min-w-0 space-y-5">
          {/* Video upload */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <Film className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Video (Mux)</h2>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              {(webinar as any)?.mux_playback_id ? "Video uploaded and ready." : "Upload your webinar video for precise sync and no overlays."}
            </p>
            <MuxVideoUpload
              webinarId={id}
              muxAssetId={(webinar as any)?.mux_asset_id ?? null}
              muxPlaybackId={(webinar as any)?.mux_playback_id ?? null}
              locked={videoLocked}
            />
          </div>
          {/* YouTube */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <Youtube className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">YouTube (fallback)</h2>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">Paste a YouTube URL to simulate live with a pre-recorded video.</p>
            {videoLocked && !webinar.youtube_url ? (
              <ProVideoLock />
            ) : (
              <div className="space-y-2">
                {!videoLocked && (
                  <Input
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://youtu.be/…"
                    className="text-sm"
                  />
                )}
                <div className="flex gap-2">
                  {!videoLocked && (
                    <Button size="sm" onClick={() => saveYoutube.mutate(youtubeUrl)}
                      disabled={saveYoutube.isPending || (youtubeUrl ?? "") === (webinar.youtube_url ?? "")}>
                      <Save className="mr-1 h-3.5 w-3.5" /> Save
                    </Button>
                  )}
                  {webinar.youtube_url && (
                    <Button variant="ghost" size="sm" onClick={() => { setYoutubeUrl(""); saveYoutube.mutate(""); }}>Remove</Button>
                  )}
                </div>
              </div>
            )}
          </div>
          {/* Simulated viewers */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Simulated viewers</h2>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              Boost the live viewer count attendees see — ₦1,000 per 100 viewers for 30 days. Added on top of real viewers, with a natural ramp.
              Boosts don't renew on their own; we email you 3 days before one ends.
            </p>
            <div className="mb-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
              <div>
                Current boost: <span className="font-semibold">{((webinar as any)?.simulated_viewers ?? 0).toLocaleString()}</span> viewers
              </div>
              {!!activeBoosts?.length && (
                <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                  {activeBoosts.map((b) => {
                    const daysLeft = Math.max(0, Math.ceil((new Date(b.expires_at).getTime() - Date.now()) / 86_400_000));
                    return (
                      <li key={b.id} className="flex justify-between gap-3">
                        <span>{b.quantity.toLocaleString()} viewers{b.source === "legacy" ? " · earlier purchase" : ""}</span>
                        <span className={daysLeft <= 3 ? "font-medium text-amber-400" : ""}>
                          ends {new Date(b.expires_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {daysLeft} day{daysLeft === 1 ? "" : "s"} left
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Viewers to add (steps of 100)</Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label="Decrease by 100"
                    onClick={() => setBoostQty((q) => Math.max(100, q - 100))}
                  >
                    −
                  </Button>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={100}
                    step={100}
                    value={boostQty}
                    // Free typing while focused; snap to the nearest 100 on blur so
                    // mobile keypads aren't fighting a mid-type rounding.
                    onChange={(e) => setBoostQty(Number(e.target.value) || 0)}
                    onBlur={(e) => setBoostQty(Math.max(100, Math.round((Number(e.target.value) || 0) / 100) * 100))}
                    className="text-center text-sm"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label="Increase by 100"
                    onClick={() => setBoostQty((q) => Math.max(100, q) + 100)}
                  >
                    +
                  </Button>
                </div>
              </div>
              <Button
                size="sm"
                onClick={handleBuyViewers}
                disabled={boostBusy || boostQty < 100}
                className="w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90"
              >
                {boostBusy ? "Loading…" : `Buy ${boostQty} viewers for 30 days · ₦${((boostQty / 100) * 1000).toLocaleString()}`}
              </Button>
            </div>
          </div>
              </div>
              <div className="min-w-0 space-y-5">
          {/* Pay Now Button */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-2 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold">Pay Now Button</h2>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">Show a checkout button to attendees during the live session.</p>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Payment URL</Label>
                <Input value={payUrl} onChange={(e) => setPayUrl(e.target.value)} placeholder="https://checkout-link.com" className="text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Button label</Label>
                <Input value={payLabel} onChange={(e) => setPayLabel(e.target.value)} placeholder="Pay Now" className="text-sm" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Offer name <span className="font-normal text-muted-foreground">(optional)</span></Label>
                  <Input value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} placeholder="The Launch Lab" maxLength={80} className="text-sm" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Price line <span className="font-normal text-muted-foreground">(optional)</span></Label>
                  <Input value={offerNote} onChange={(e) => setOfferNote(e.target.value)} placeholder="₦25,000 · one-time" maxLength={80} className="text-sm" />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">Shown next to the button under the video. Without an offer name, the webinar title is used. A price typed as a plain number gets ₦ added, e.g. 30000 shows as ₦30,000.</p>
              <div className="space-y-1.5">
                <Label className="text-xs">Auto-show after (minutes)</Label>
                <Input type="number" min="1" value={payAutoMin} onChange={(e) => setPayAutoMin(e.target.value)} placeholder="e.g. 20" className="text-sm" />
              </div>
              <Button size="sm" onClick={() => savePayButton.mutate()} disabled={savePayButton.isPending}>
                <Save className="mr-1 h-3.5 w-3.5" /> Save
              </Button>
            </div>
          </div>
              </div>
              <div className="min-w-0 space-y-5 xl:col-span-2">
                <AiChatSection webinarId={webinar.id} title={webinar.title} durationMin={webinar.duration_min} muxAssetId={(webinar as any).mux_asset_id ?? null} initialCountry={(webinar as any).chat_country ?? null} initialTranscript={(webinar as any).transcript_cues ?? null} unlocked={editingAsAdmin} />
                <RecordingsSection webinarId={webinar.id} />
              </div>
            </div>
          )}

          {tab === "registrants" && (
            <div className="space-y-5">
              <AttendanceSection webinarId={webinar.id} slug={webinar.slug} registrations={(registrations ?? []) as any[]} durationMin={webinar.duration_min}
                offerMin={(webinar as any).pay_button_url ? ((webinar as any).pay_button_auto_minutes ?? null) : null} />
              <SourcesSection registrations={(registrations ?? []) as RegRow[]} publicUrl={publicUrl} />
              {isAdmin && webinar.host_id === user?.id && (
                <TrackedLinksAdmin webinarId={webinar.id} publicUrl={publicUrl} places={LINK_PLACES} registrations={(registrations ?? []) as { tracked_link_id?: string | null }[]} />
              )}
          {/* Recent registrations */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Recent registrations</h2>
              <Button
                variant="outline"
                size="sm"
                onClick={exportRegistrationsCsv}
                disabled={!registrations?.length}
                title={isPro ? "Download all registrants as CSV" : "Pro feature — upgrade to export"}
              >
                {isPro ? <Upload className="mr-1.5 h-3.5 w-3.5" /> : <Lock className="mr-1.5 h-3.5 w-3.5" />}
                Export CSV
              </Button>
            </div>
            {!registrations?.length ? (
              <p className="text-sm text-muted-foreground">No registrations yet — share your link to start collecting signups.</p>
            ) : (
              <div className="divide-y divide-border">
                {registrations.slice(0, 20).map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-3">
                    <div>
                      <div className="text-sm font-medium">{r.name || r.email}</div>
                      <div className="text-xs text-muted-foreground">
                        {r.email}{(r as any).phone ? ` · ${(r as any).phone}` : ""}
                      </div>
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      {(r as any).source && <div className="mb-0.5 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{(r as any).source}</div>}
                      <div>{new Date(r.registered_at).toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
            </div>
          )}

          {tab === "emails" && <EmailsOverview webinarId={webinar.id} />}

          {tab === "comments" && <CommentsInbox webinar={webinar} canReply={webinar.host_id === user?.id} canModerate={webinar.host_id === user?.id || !!isAdmin} />}

          {tab === "handouts" && <HandoutsSection webinarId={webinar.id} />}

          {tab === "promote" && (
            <div className="space-y-5">
          {/* Registration link */}
          <div className="rounded-2xl border border-border bg-card/70 p-5 shadow-card">
            <h2 className="mb-3 text-base font-semibold">Registration page</h2>
            <div className="flex flex-wrap items-center gap-2">
              <code className="flex-1 truncate rounded-md bg-muted px-3 py-2 text-sm min-w-0">{publicUrl}</code>
              <Button variant="outline" size="sm" onClick={copyUrl}><Copy className="mr-1 h-3.5 w-3.5" /> Copy</Button>
              <a href={publicUrl} target="_blank" rel="noreferrer">
                <Button variant="outline" size="sm"><ExternalLink className="mr-1 h-3.5 w-3.5" /> Open</Button>
              </a>
            </div>
          </div>
              <EmbedSection slug={webinar.slug} />
              <PixelsSection webinarId={webinar.id} isPro={isPro} initialMeta={(webinar as any).meta_pixel_id ?? null} initialTikTok={(webinar as any).tiktok_pixel_id ?? null} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Automated webinars pause 3 days after the host's Pro ends (until they renew).
function AutomationPauseNotice({ webinar }: { webinar: any }) {
  if (!webinar?.is_automated) return null;
  const pausedAt: string | null = webinar.automation_paused_at ?? null;
  const warnedAt: string | null = webinar.automation_pause_warned_at ?? null;
  if (!pausedAt && !warnedAt) return null;
  const renew = <Link to="/dashboard/billing" className="font-medium text-primary underline">Renew Pro</Link>;
  if (pausedAt) {
    return (
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground">
        <span className="font-semibold">Paused.</span> Pro has ended, so no new sessions start and the registration page isn't taking sign-ups. {renew} to start it again.
      </div>
    );
  }
  const pauseOn = new Date(new Date(warnedAt!).getTime() + 3 * 24 * 60 * 60 * 1000).toLocaleString(undefined, {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  });
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
      <span className="font-semibold">Pauses {pauseOn}.</span> Pro has ended. Automated webinars are a Pro feature, so this one stops running new sessions then. {renew} to keep it running.
    </div>
  );
}
