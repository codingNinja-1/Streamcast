import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CreditCard, Circle, Square } from "lucide-react";
import { LiveStage } from "@/components/live-stage";
import { YouTubeStage } from "@/components/youtube-stage";
import { MuxStage } from "@/components/mux-stage";
import { ChatPanel } from "@/components/chat-panel";
import { ShareButton } from "@/components/share-button";
import { Button } from "@/components/ui/button";
import { getHostLiveKitToken } from "@/lib/livekit.functions";
import { createRecordingEntry, finalizeRecording } from "@/lib/recording.functions";
import { supabase } from "@/integrations/supabase/client";
import { useViewerCount } from "@/hooks/use-viewer-count";
import { Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/dashboard/webinars/$id/live")({
  component: HostLive,
});

function HostLive() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchToken = useServerFn(getHostLiveKitToken);

  const { data: webinar, isLoading: loadingWebinar, error: webinarError } = useQuery({
    queryKey: ["webinar", id],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await supabase.from("webinars").select("*").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });

  const isMux = !!(webinar as any)?.mux_playback_id;
  const isYouTube = !isMux && !!webinar?.youtube_url;
  const isSimulated = isMux || isYouTube;

  // Always reset live_started_at when entering the studio so replay chat timing starts fresh.
  // Stale live_started_at from a previous session would make videoTime a huge number and
  // show all AI chat messages immediately.
  const markLive = useMutation({
    mutationFn: async () => {
      if (!webinar) return;
      // Only set status — live_started_at is set once below, guarded against being
      // overwritten on remount (page refresh, nav away/back, hot reload), which was
      // resetting the chat-reveal clock to ~0 every time and "freezing" chat on the
      // earliest AI seed messages.
      const { error } = await supabase.from("webinars").update({ status: "live" } as any).eq("id", id);
      if (error) throw error;
      if (!(webinar as any)?.live_started_at) {
        await supabase
          .from("webinars")
          .update({ live_started_at: new Date().toISOString() } as any)
          .eq("id", id)
          .is("live_started_at", null);
      }
    },
  });
  useEffect(() => {
    // For automated webinars, start_occurrence manages status — don't override it here
    if (isSimulated && !(webinar as any)?.is_automated && webinar) markLive.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSimulated, webinar?.id]);

  // For automated webinars: get the current live occurrence so we can end it when video finishes
  const { data: liveOccurrence } = useQuery({
    queryKey: ["host-live-occ", id],
    enabled: !!webinar?.is_automated && !!webinar?.id,
    queryFn: async () => {
      const { data } = await supabase
        .rpc("get_current_live_occurrence", { _webinar_id: id })
        .maybeSingle();
      return data as { id: string; starts_at: string; ends_at: string | null } | null;
    },
    refetchInterval: 15000,
  });

  const endOccurrence = useMutation({
    mutationFn: async (occurrenceId: string) => {
      await supabase.rpc("end_occurrence", { _occurrence_id: occurrenceId });
    },
  });

  const togglePayButton = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase
        .from("webinars")
        .update({ pay_button_enabled: enabled } as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["webinar", id] }),
    onError: (e: Error) => toast.error(e.message),
  });

  // Track when the video finishes so we can clear chat and stop timers
  const [sessionEnded, setSessionEnded] = useState(false);

  const handleEnded = useCallback(() => {
    setSessionEnded(true);
    if ((webinar as any)?.is_automated && liveOccurrence) endOccurrence.mutate(liveOccurrence.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(webinar as any)?.is_automated, liveOccurrence?.id]);

  // Hard ceiling — if the video's own end-of-playback event never fires (shorter
  // video than the scheduled slot, missed postMessage event, etc.) force the
  // session to end at its scheduled ends_at so it can't stay "live" forever.
  useEffect(() => {
    if (!liveOccurrence?.ends_at || sessionEnded) return;
    const ms = new Date(liveOccurrence.ends_at).getTime() - Date.now();
    if (ms <= 0) {
      handleEnded();
      return;
    }
    const timer = setTimeout(handleEnded, ms);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOccurrence?.id, liveOccurrence?.ends_at, sessionEnded]);

  // Video time for recording chat offsets — null after session ends so chat clears.
  // For automated webinars, only trust an actual live occurrence — never fall back to
  // the webinar-level live_started_at, which can be stale from a much earlier session.
  const liveStartedAt = (webinar as any)?.is_automated
    ? (liveOccurrence?.starts_at ?? null)
    : webinar?.live_started_at;
  const [videoTime, setVideoTime] = useState<number | null>(null);
  useEffect(() => {
    if (!liveStartedAt || !isSimulated || sessionEnded) { setVideoTime(null); return; }
    const tick = () =>
      setVideoTime(Math.max(0, Math.floor((Date.now() - new Date(liveStartedAt).getTime()) / 1000)));
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [liveStartedAt, isSimulated, sessionEnded]);

  const autoTriggeredRef = useRef(false);
  const [autoShowIn, setAutoShowIn] = useState<string | null>(null);

  // Reset auto-trigger only when a new live session starts, NOT when host manually hides
  useEffect(() => {
    autoTriggeredRef.current = false;
  }, [(webinar as any)?.live_started_at]);

  useEffect(() => {
    const w = webinar as any;
    if (!w?.pay_button_auto_minutes || !w?.live_started_at || w?.pay_button_enabled || sessionEnded) {
      setAutoShowIn(null);
      return;
    }
    const targetMs = new Date(w.live_started_at).getTime() + w.pay_button_auto_minutes * 60000;
    const tick = () => {
      const remaining = targetMs - Date.now();
      if (remaining <= 0) {
        setAutoShowIn(null);
        if (!autoTriggeredRef.current) {
          autoTriggeredRef.current = true;
          togglePayButton.mutate(true);
        }
      } else {
        const m = Math.floor(remaining / 60000);
        const s = Math.floor((remaining % 60000) / 1000);
        setAutoShowIn(`${m}:${String(s).padStart(2, "0")}`);
      }
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(webinar as any)?.pay_button_auto_minutes, (webinar as any)?.live_started_at, (webinar as any)?.pay_button_enabled]);

  const { data: tokenData, isLoading: loadingToken, error: tokenError } = useQuery({
    queryKey: ["lk-host", id],
    enabled: !!webinar && !isSimulated,
    queryFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      return fetchToken({ data: { webinarId: id, accessToken } });
    },
    staleTime: 1000 * 60 * 30,
    retry: false,
  });

  const viewerCount = useViewerCount(webinar?.id, false);

  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingIdRef = useRef<string | null>(null);
  const recordingStartRef = useRef<number>(0);
  const createEntry = useServerFn(createRecordingEntry);
  const finalize = useServerFn(finalizeRecording);

  const recordingMutation = useMutation({
    mutationFn: async () => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");

      if (isRecording) {
        // Stop recording
        mediaRecorderRef.current?.stop();
        // onstop handler (below) will upload and finalize
      } else {
        // Start recording — capture camera + mic directly from browser
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
          ? "video/webm;codecs=vp9,opus"
          : "video/webm";
        const recorder = new MediaRecorder(stream, { mimeType });
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          if (!chunksRef.current.length || !recordingIdRef.current) return;
          setIsUploading(true);
          try {
            const rawBlob = new Blob(chunksRef.current, { type: mimeType });
            // Browser WebM lacks duration metadata — fix it so Mux can process the file
            const duration = Date.now() - recordingStartRef.current;
            const fixWebmDuration = (await import("fix-webm-duration")).default;
            const blob = await fixWebmDuration(rawBlob, duration);
            const fileName = `${id}/${recordingIdRef.current}.webm`;
            const bucket = "Recordings";

            // Upload to Supabase Storage
            const { error: uploadErr } = await supabase.storage
              .from(bucket)
              .upload(fileName, blob, { contentType: mimeType, upsert: true });
            if (uploadErr) throw new Error(`Upload failed: ${uploadErr.message}`);

            // Trigger Mux ingest on server
            await finalize({ data: { recordingId: recordingIdRef.current!, webinarId: id, filePath: fileName, accessToken: accessToken! } });
            toast.success("Recording uploaded — Mux is processing it");
            qc.invalidateQueries({ queryKey: ["recordings", id] });
          } catch (e: any) {
            toast.error(e.message);
          } finally {
            setIsUploading(false);
          }
        };

        // Create DB entry first so we have an ID
        const { recordingId } = await createEntry({ data: { webinarId: id, accessToken } });
        recordingIdRef.current = recordingId;

        recordingStartRef.current = Date.now();
        recorder.start(5000); // collect a chunk every 5s
        mediaRecorderRef.current = recorder;
        setIsRecording(true);
        toast.success("Recording started");
      }
    },
    onSuccess: () => { if (isRecording) setIsRecording(false); },
    onError: (e: Error) => toast.error(e.message),
  });

  const shareUrl = webinar
    ? `${window.location.origin}/w/${webinar.slug}${isSimulated ? "/live" : ""}`
    : "";
  const isLoading = loadingWebinar || (!isSimulated && loadingToken);
  const error = webinarError || tokenError;

  return (
    <div className="flex h-[100dvh] flex-col bg-background">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <Link
          to="/dashboard/webinars/$id"
          params={{ id }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Exit studio
        </Link>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">
            Host studio · {sessionEnded ? "ENDED" : "LIVE"}
          </span>
          {!sessionEnded && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-foreground">
              <Eye className="h-3.5 w-3.5" /> {viewerCount}
            </span>
          )}
          {!sessionEnded && !isSimulated && (
            <Button
              size="sm"
              variant={isRecording ? "destructive" : "outline"}
              className="gap-1.5"
              onClick={() => recordingMutation.mutate()}
              disabled={recordingMutation.isPending || isUploading}
            >
              {isUploading ? (
                <><div className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" /> Uploading…</>
              ) : isRecording ? (
                <><Square className="h-3 w-3 fill-current" /> Stop recording</>
              ) : (
                <><Circle className="h-3 w-3 fill-red-500 text-red-500" /> Record</>
              )}
            </Button>
          )}
          {webinar && (
            <ShareButton
              url={shareUrl}
              title={webinar.title}
              text={`I'm live now: ${webinar.title}`}
              label="Share"
            />
          )}
        </div>
      </header>
      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        <main className="relative min-h-0 flex-1 overflow-hidden">
          {isLoading && (
            <div className="grid h-full place-items-center text-muted-foreground">
              Connecting to studio…
            </div>
          )}
          {error && (
            <div className="grid h-full place-items-center text-destructive">
              {(error as Error).message}
            </div>
          )}
          {!isLoading && !error && isSimulated && webinar && (webinar as any)?.is_automated && !liveOccurrence && (
            <div className="grid h-full place-items-center text-center text-muted-foreground">
              <div>
                <p>No live session is currently scheduled for this webinar.</p>
                <p className="mt-1 text-sm">The next occurrence hasn't started yet — come back when it's due.</p>
              </div>
            </div>
          )}
          {!isLoading && !error && isSimulated && webinar && (!(webinar as any)?.is_automated || liveOccurrence) && (
            isMux ? (
              <MuxStage
                playbackId={(webinar as any).mux_playback_id}
                title={webinar.title}
                startedAt={liveStartedAt}
                onEnded={handleEnded}
              />
            ) : (
              <YouTubeStage
                url={webinar.youtube_url!}
                title={webinar.title}
                startedAt={liveStartedAt}
                onEnded={handleEnded}
              />
            )
          )}
          {!isLoading && !error && !isSimulated && tokenData && (
            <LiveStage
              url={tokenData.url}
              token={tokenData.token}
              publish
              onLeave={async () => {
                // Stop any active recording before ending (onstop handler uploads it)
                if (isRecording && mediaRecorderRef.current) {
                  mediaRecorderRef.current.stop();
                  setIsRecording(false);
                }
                // End the webinar immediately when the host leaves the room
                await supabase
                  .from("webinars")
                  .update({ status: "ended", live_started_at: null } as any)
                  .eq("id", id);
                navigate({ to: "/dashboard/webinars/$id", params: { id } });
              }}
            />
          )}
          {webinar && (webinar as any).pay_button_url && !sessionEnded && (
            <div className="pointer-events-auto absolute bottom-4 left-4 z-10 flex items-center gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-card backdrop-blur">
              <CreditCard className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs font-semibold">Pay Now Button</div>
                {(webinar as any).pay_button_enabled ? (
                  <div className="text-[11px] text-emerald-400">Visible to attendees</div>
                ) : autoShowIn ? (
                  <div className="text-[11px] text-muted-foreground">Auto-shows in {autoShowIn}</div>
                ) : (
                  <div className="text-[11px] text-muted-foreground">Hidden</div>
                )}
              </div>
              <Button
                size="sm"
                variant={(webinar as any).pay_button_enabled ? "destructive" : "default"}
                className="shrink-0"
                onClick={() => {
                  const newVal = !(webinar as any).pay_button_enabled;
                  // Mark as triggered so the auto-show timer never re-enables after a manual hide
                  if (newVal) autoTriggeredRef.current = true;
                  togglePayButton.mutate(newVal);
                }}
                disabled={togglePayButton.isPending}
              >
                {(webinar as any).pay_button_enabled ? "Hide" : "Show"}
              </Button>
            </div>
          )}
        </main>
        {webinar && !sessionEnded && <ChatPanel
          webinarId={webinar.id}
          hostId={webinar.host_id}
          videoTime={videoTime}
          since={!isSimulated ? (webinar as any).live_started_at : null}
        />}
      </div>
    </div>
  );
}
