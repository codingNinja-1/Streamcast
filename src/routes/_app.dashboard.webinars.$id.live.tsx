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
import { priceLine } from "@/lib/webinar-display";
import { Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";

// ?occ=<showing id> opens a specific showing. Daily webinars can have two
// showings live at once (a long video, showings 30 minutes apart), and the host
// or an admin picks which one to watch from the Showings tab.
const Search = z.object({ occ: z.string().uuid().optional() });

export const Route = createFileRoute("/_app/dashboard/webinars/$id/live")({
  validateSearch: (s) => Search.parse(s),
  component: HostLive,
});

function HostLive() {
  const { id } = Route.useParams();
  const { occ: pickedOcc } = Route.useSearch();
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
  const { data: liveOccurrence, isError: liveOccFailed } = useQuery({
    queryKey: ["host-live-occ", id, pickedOcc ?? null],
    enabled: !!webinar?.is_automated && !!webinar?.id,
    queryFn: async () => {
      if (pickedOcc) {
        const { data, error } = await supabase
          .from("webinar_occurrences")
          .select("id,starts_at,ends_at,status")
          .eq("id", pickedOcc)
          .eq("webinar_id", id)
          .maybeSingle();
        if (error) throw error;
        if (data?.status === "live") return { id: data.id, starts_at: data.starts_at, ends_at: data.ends_at };
        // The picked showing has ended (or not started): show what's on now
        // instead of "Off air" while other showings are running.
      }
      const { data, error } = await supabase
        .rpc("get_current_live_occurrence", { _webinar_id: id })
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as { id: string; starts_at: string; ends_at: string | null } | null;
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
  }, [liveStartedAt]);

  useEffect(() => {
    const w = webinar as any;
    // Counts down from the showing on screen. The webinar-wide live_started_at
    // is the newest showing to start, so with one every 5 minutes it said
    // "shows in 44:37" for a showing already 32 minutes in.
    if (!w?.pay_button_auto_minutes || !liveStartedAt || w?.pay_button_enabled || sessionEnded) {
      setAutoShowIn(null);
      return;
    }
    const targetMs = new Date(liveStartedAt).getTime() + w.pay_button_auto_minutes * 60000;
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
  }, [(webinar as any)?.pay_button_auto_minutes, liveStartedAt, (webinar as any)?.pay_button_enabled, sessionEnded]);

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

  // Points at the showing on screen, so people join at the same moment.
  const shareUrl = webinar
    ? `${window.location.origin}/w/${webinar.slug}${isSimulated ? "/live" : ""}${isSimulated && (webinar as any).is_automated && liveOccurrence ? `?occ=${liveOccurrence.id}` : ""}`
    : "";
  const isLoading = loadingWebinar || (!isSimulated && loadingToken);
  const error = webinarError || tokenError;

  const w = webinar as any;
  // Still looking for the showing, or the lookup failed (connection dropped):
  // say so, rather than "No showing is running right now".
  // `undefined` means no answer yet (null means "nothing is live"), so this
  // also covers the moment the page opens before the lookup has started,
  // which flashed "No showing is running right now" for a second.
  const findingShowing = !!w?.is_automated && isSimulated && liveOccurrence === undefined;
  const waitingForShowing = !!w?.is_automated && isSimulated && !liveOccurrence && !findingShowing;
  const onAir = !sessionEnded && !waitingForShowing;

  return (
    <div className="flex h-[100dvh] flex-col p-2 font-display md:p-5" style={{ background: "var(--gradient-hero)" }}>
      <div className="mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 flex-col rounded-[28px] border border-border bg-card/40 p-3 shadow-card md:p-5">
      <header className="flex items-center gap-3 px-1 pb-3 md:pb-4">
        <Link
          to="/dashboard/webinars/$id"
          params={{ id }}
          aria-label="Exit studio"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Exit</span>
        </Link>
        {onAir ? (
          <span className="shrink-0 rounded-full bg-live px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.18em] text-live-foreground">● LIVE</span>
        ) : (
          <span className="shrink-0 rounded-full border border-border px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.18em] text-muted-foreground">{sessionEnded ? "ENDED" : "OFF AIR"}</span>
        )}
        {webinar && <h1 className="min-w-0 truncate text-base font-bold tracking-tight md:text-xl">{webinar.title}</h1>}
        <div className="ml-auto flex shrink-0 items-center gap-3">
          <span className="hidden font-mono text-[11px] tracking-[0.2em] text-muted-foreground lg:inline">
            HOST STUDIO{w?.is_automated && liveOccurrence ? ` · ${new Intl.DateTimeFormat("en-US", { timeZone: w.timezone || "Africa/Lagos", hour: "numeric", minute: "2-digit" }).format(new Date(liveOccurrence.starts_at))} SHOWING` : ""}
          </span>
          {onAir && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-[0.2em] text-muted-foreground">
              <Eye className="h-3.5 w-3.5" /> {viewerCount.toLocaleString()}<span className="hidden sm:inline"> WATCHING</span>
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
            <div className="hidden sm:block">
              <ShareButton
                url={shareUrl}
                title={webinar.title}
                text={`I'm live now: ${webinar.title}`}
                label="Share"
              />
            </div>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:gap-4">
        <div className="flex min-h-0 flex-1 flex-col gap-3">
        <main className="relative min-h-[200px] flex-1 overflow-hidden rounded-2xl border border-border bg-black">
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
          {!isLoading && !error && webinar && findingShowing && (
            <div className="grid h-full place-items-center p-6 text-center text-muted-foreground">
              <div>
                <p className="text-base font-semibold text-foreground">{liveOccFailed ? "Reconnecting…" : "Finding the showing…"}</p>
                {liveOccFailed && <p className="mt-1 text-sm">Check your internet connection. This page reconnects on its own.</p>}
              </div>
            </div>
          )}
          {!isLoading && !error && webinar && waitingForShowing && (
            <div className="grid h-full place-items-center p-6 text-center">
              <div className="max-w-sm">
                <div className="font-mono text-[11px] font-semibold tracking-[0.2em] text-muted-foreground">OFF AIR</div>
                <p className="mt-3 text-lg font-bold">No showing is running right now</p>
                <p className="mt-1 text-sm text-muted-foreground">The room opens on its own when the next showing is due.</p>
                <Link to="/dashboard/webinars/$id" params={{ id }} className="mt-5 inline-block text-sm font-medium text-primary hover:underline">
                  See upcoming showings
                </Link>
              </div>
            </div>
          )}
          {!isLoading && !error && isSimulated && webinar && (!(webinar as any)?.is_automated || liveOccurrence) && (
            isMux ? (
              <MuxStage
                key={liveOccurrence?.id ?? "live"}
                playbackId={(webinar as any).mux_playback_id}
                title={webinar.title}
                startedAt={liveStartedAt}
                onEnded={handleEnded}
              />
            ) : (
              <YouTubeStage
                key={liveOccurrence?.id ?? "live"}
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
        </main>
        {w?.pay_button_url && !sessionEnded && (
          <PayNowControl
            offerTitle={w.pay_offer_title?.trim() || w.title}
            note={w.pay_offer_note?.trim() || null}
            visible={!!w.pay_button_enabled}
            autoShowIn={autoShowIn}
            busy={togglePayButton.isPending}
            onToggle={() => {
              const newVal = !w.pay_button_enabled;
              // Mark as triggered so the auto-show timer never re-enables after a manual hide
              if (newVal) autoTriggeredRef.current = true;
              togglePayButton.mutate(newVal);
            }}
          />
        )}
        </div>
        {webinar && !sessionEnded && <ChatPanel
          variant="card"
          webinarId={webinar.id}
          hostId={webinar.host_id}
          videoTime={videoTime}
          since={!isSimulated ? w.live_started_at : null}
        />}
      </div>
      </div>
    </div>
  );
}

// The host's Pay Now switch, under the video: shows the offer the way attendees
// will see it, whether it's on screen yet, and one button to show or hide it.
function PayNowControl({ offerTitle, note, visible, autoShowIn, busy, onToggle }: {
  offerTitle: string; note: string | null; visible: boolean; autoShowIn: string | null; busy: boolean; onToggle: () => void;
}) {
  return (
    <div className={`flex items-center gap-4 rounded-2xl border px-4 py-3 md:px-6 md:py-4 ${visible ? "border-emerald-500/40 bg-emerald-500/5" : "border-border bg-background/70"}`}>
      <div className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground sm:grid">
        <CreditCard className="h-5 w-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className={`font-mono text-[10px] font-semibold tracking-[0.18em] ${visible ? "text-emerald-400" : "text-muted-foreground"}`}>
          PAY NOW · {visible ? "ON SCREEN" : autoShowIn ? `SHOWS IN ${autoShowIn}` : "HIDDEN"}
        </div>
        <div className="mt-0.5 truncate text-base font-bold tracking-tight">{offerTitle}</div>
        {note && <div className="truncate text-sm text-muted-foreground">{priceLine(note)}</div>}
      </div>
      <Button
        variant={visible ? "secondary" : "default"}
        className="shrink-0 rounded-xl px-5 md:px-7"
        onClick={onToggle}
        disabled={busy}
      >
        {visible ? "Hide offer" : "Show offer now"}
      </Button>
    </div>
  );
}
