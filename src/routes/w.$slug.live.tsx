import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { useEffect, useCallback, useState, useRef } from "react";
import { ArrowLeft, Paperclip, FileText, X as XIcon } from "lucide-react";
import { LiveStage } from "@/components/live-stage";
import { YouTubeStage } from "@/components/youtube-stage";
import { MuxStage } from "@/components/mux-stage";
import { ChatPanel } from "@/components/chat-panel";
import { ShareButton } from "@/components/share-button";
import { getAttendeeLiveKitToken } from "@/lib/livekit.functions";
import { trackWebinarEvent } from "@/lib/pixels";
import { supabase } from "@/integrations/supabase/client";
import { useViewerCount } from "@/hooks/use-viewer-count";
import { simulatedViewerCount, seedFromId } from "@/lib/simulated-viewers";
import { useReactions, ReactionBar, ReactionFloats } from "@/components/reactions";
import { useWatchTracking } from "@/hooks/use-watch-tracking";
import { priceLine } from "@/lib/webinar-display";

// t: the registrant's personal join token. occ: a shared showing — the Share
// button adds it so whoever opens the link joins the same showing, at the same
// point in the video, instead of whichever overlapping showing started last.
const Search = z.object({ t: z.string().optional(), occ: z.string().uuid().optional().catch(undefined) });

export const Route = createFileRoute("/w/$slug/live")({
  validateSearch: (s) => Search.parse(s),
  component: AttendeeLive,
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center text-muted-foreground">
      Invalid join link.
    </div>
  ),
});

function JoinGateLiveStage({ url, token, title }: { url: string; token: string; title: string }) {
  const [joined, setJoined] = useState(false);
  if (!joined) {
    return (
      <div className="grid h-full place-items-center bg-background p-6">
        <div className="flex flex-col items-center gap-6 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-3xl">🎙️</div>
          <div>
            <div className="text-lg font-semibold">{title}</div>
            <div className="mt-1 text-sm text-muted-foreground">Click below to join and enable your audio</div>
          </div>
          <button
            onClick={() => setJoined(true)}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-3.5 text-base font-bold text-primary-foreground shadow-lg transition hover:opacity-90 active:scale-95"
          >
            ▶ Join Webinar
          </button>
          <p className="max-w-xs text-xs text-muted-foreground">
            Your browser requires a tap before playing audio. Clicking above enables both video and sound.
          </p>
        </div>
      </div>
    );
  }
  return <LiveStage url={url} token={token} />;
}

function AttendeeLive() {
  const { slug } = Route.useParams();
  // Host's ad pixels: entering the room counts as viewing the content.
  useEffect(() => {
    trackWebinarEvent(slug, "ViewContent");
  }, [slug]);
  const { t, occ: sharedOccId } = Route.useSearch();
  const fetchToken = useServerFn(getAttendeeLiveKitToken);

  const { data: webinar, isLoading: loadingWebinar, error: webinarError } = useQuery({
    queryKey: ["public-webinar", slug],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("webinars")
        .select("id,title,slug,status,scheduled_at,youtube_url,mux_playback_id,live_started_at,is_automated,host_id,pay_button_url,pay_button_label,pay_button_enabled,pay_button_auto_minutes,simulated_viewers")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw notFound();
      return data;
    },
    refetchInterval: 15000,
  });

  // The offer shown beside the Pay Now button. Fetched on its own so the room
  // still works if these optional columns aren't there.
  const { data: offer } = useQuery({
    queryKey: ["webinar-offer", webinar?.id],
    enabled: !!webinar?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from("webinars").select("pay_offer_title,pay_offer_note" as any).eq("id", webinar!.id).maybeSingle();
      if (error) return null;
      return data as unknown as { pay_offer_title: string | null; pay_offer_note: string | null } | null;
    },
    staleTime: 60_000,
  });

  // For automated webinars, look up the registrant's occurrence via join token
  const { data: regInfo, isLoading: loadingReg, isError: regFailed } = useQuery({
    queryKey: ["reg-occ", slug, t],
    enabled: !!webinar?.is_automated && !!t,
    queryFn: async () => {
      const { data } = await supabase
        .rpc("get_occurrence_by_join_token", { _join_token: t! })
        .maybeSingle();
      return data as { id: string; starts_at: string; ends_at: string; status: string; live_started_at: string | null } | null;
    },
    refetchInterval: 10000,
  });

  const qc = useQueryClient();

  // Currently live occurrence (any attendee can use this)
  const { data: liveOccurrence, isLoading: loadingLiveOcc, isError: liveOccFailed } = useQuery({
    queryKey: ["live-occ-anon", webinar?.id],
    enabled: !!webinar?.is_automated && !!webinar?.id,
    queryFn: async () => {
      const { data } = await supabase
        .rpc("get_current_live_occurrence", { _webinar_id: webinar!.id })
        .maybeSingle();
      return data as { id: string; starts_at: string; ends_at: string; status: string; live_started_at: string | null } | null;
    },
    refetchInterval: 10000,
  });

  // Viewers without a personal link stay in the showing they joined: the one
  // named in a shared link, or the one that was live when they arrived. Showings
  // overlap (a long video every 30 minutes), so "whatever is live now" changes
  // under an open page; following it restarted the video mid-session.
  const [joinedOccId, setJoinedOccId] = useState<string | null>(sharedOccId ?? null);
  const playedJoinedRef = useRef(false);
  const { data: joinedOcc } = useQuery({
    queryKey: ["joined-occ", webinar?.id, joinedOccId],
    enabled: !!webinar?.is_automated && !!webinar?.id && !!joinedOccId && !t,
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id, starts_at, ends_at, status, live_started_at")
        .eq("id", joinedOccId!)
        .eq("webinar_id", webinar!.id)
        .maybeSingle();
      return data as { id: string; starts_at: string; ends_at: string; status: string; live_started_at: string | null } | null;
    },
    refetchInterval: 10000,
  });

  // Next upcoming scheduled occurrence — used for the countdown modal.
  // Look back 5 min so a just-started occurrence isn't dropped from the query
  // before liveOccurrence has a chance to pick it up.
  const { data: nextOccurrence, isLoading: loadingNext, isError: nextFailed } = useQuery({
    queryKey: ["next-occ", webinar?.id],
    enabled: !!webinar?.is_automated && !!webinar?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id, starts_at, status")
        .eq("webinar_id", webinar!.id)
        .eq("status", "scheduled")
        .gte("starts_at", new Date(Date.now() - 5 * 60 * 1000).toISOString())
        .order("starts_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      return data as { id: string; starts_at: string } | null;
    },
    refetchInterval: 15000,
  });

  // Real-time: when host toggles pay button, invalidate webinar query instantly
  useEffect(() => {
    if (!webinar?.id) return;
    const channel = supabase
      .channel(`webinar-ctrl:${webinar.id}`)
      .on("postgres_changes",
        { event: "UPDATE", schema: "public", table: "webinars", filter: `id=eq.${webinar.id}` },
        () => qc.invalidateQueries({ queryKey: ["public-webinar", slug] })
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [webinar?.id]);

  const endOccurrence = useMutation({
    mutationFn: async (occurrenceId: string) => {
      await supabase.rpc("end_occurrence", { _occurrence_id: occurrenceId });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reg-occ", slug, t] });
      qc.invalidateQueries({ queryKey: ["live-occ-anon", webinar?.id] });
    },
  });

  // Once a viewer's showing ends it stays ended ("Session ended"); a later
  // showing starting doesn't pull them back to the start of the video.
  const [sessionEnded, setSessionEnded] = useState(false);

  const handleEnded = useCallback((occurrenceId: string) => {
    setSessionEnded(true);
    endOccurrence.mutate(occurrenceId);
  }, []);

  // The joined showing, as soon as either query has it (no flash of the
  // countdown while its own row loads).
  const pinnedOcc = joinedOccId
    ? (joinedOcc?.id === joinedOccId ? joinedOcc : liveOccurrence?.id === joinedOccId ? liveOccurrence : null)
    : null;

  useEffect(() => {
    if (t || !webinar?.is_automated) return;
    if (joinedOccId && pinnedOcc) {
      if (pinnedOcc.status === "live") playedJoinedRef.current = true;
      // Watched it to the end (ended elsewhere, e.g. by the scheduler).
      else if (playedJoinedRef.current) setSessionEnded(true);
      // A shared link to a showing that already finished: join what's on now.
      else setJoinedOccId(null);
      return;
    }
    if (!joinedOccId && liveOccurrence?.id) setJoinedOccId(liveOccurrence.id);
  }, [t, webinar?.is_automated, joinedOccId, pinnedOcc?.status, liveOccurrence?.id]);

  // Auto-start the occurrence at its scheduled time so all attendees sync simultaneously
  useEffect(() => {
    if (!regInfo?.id || regInfo.status !== "scheduled") return;
    const ms = new Date(regInfo.starts_at).getTime() - Date.now();

    const doStart = async () => {
      await supabase.rpc("start_occurrence", { _occurrence_id: regInfo.id });
      qc.invalidateQueries({ queryKey: ["reg-occ", slug, t] });
      qc.invalidateQueries({ queryKey: ["live-occ-anon", webinar?.id] });
    };

    if (ms <= 0) {
      doStart();
      return;
    }
    const timer = setTimeout(doStart, ms);
    return () => clearTimeout(timer);
  }, [regInfo?.id, regInfo?.status]);

  const isMux = !!(webinar as any)?.mux_playback_id;
  const isYouTube = !isMux && !!webinar?.youtube_url;
  const isSimulated = isMux || isYouTube;

  // Which occurrence to play. An attendee who joined via a registration token
  // is pinned to THEIR OWN slot — they wait for it and are never dropped into
  // an earlier showing that happens to be live. Token-less viewers play the
  // showing they joined (see joinedOccId) until it ends.
  const hasOwnOccurrence = !!t && !!webinar?.is_automated;
  const liveOccToPlay = hasOwnOccurrence
    ? (regInfo?.status === "live" ? regInfo : null)
    : joinedOccId
      ? (pinnedOcc?.status === "live" ? pinnedOcc : null)
      : (liveOccurrence ?? null);
  // Joined showing still loading: hold the countdown overlay back meanwhile.
  const resolvingJoined = !hasOwnOccurrence && !!joinedOccId && !pinnedOcc;

  // Which occurrence the pre-show countdown targets (and may client-side start).
  // Token holders wait for THEIR slot; token-less viewers wait for the webinar's
  // next scheduled occurrence.
  const awaitOccurrence = hasOwnOccurrence
    ? (regInfo && regInfo.status === "scheduled" ? { id: regInfo.id, starts_at: regInfo.starts_at } : null)
    : (nextOccurrence ?? null);

  // Hard ceiling — if the video's own end-of-playback event never fires (shorter
  // video than the scheduled slot, missed postMessage event, etc.) force the
  // session to end at its scheduled ends_at so it can't stay "live" forever.
  useEffect(() => {
    if (!liveOccToPlay?.ends_at || !liveOccToPlay?.id || sessionEnded) return;
    const ms = new Date(liveOccToPlay.ends_at).getTime() - Date.now();
    if (ms <= 0) {
      handleEnded(liveOccToPlay.id);
      return;
    }
    const timer = setTimeout(() => handleEnded(liveOccToPlay.id), ms);
    return () => clearTimeout(timer);
  }, [liveOccToPlay?.id, liveOccToPlay?.ends_at, sessionEnded, handleEnded]);

  // Countdown to the next scheduled occurrence.
  // When it hits zero, act as a client-side fallback: call start_occurrence in case
  // pg_cron missed the tick (e.g. project was paused), then poll aggressively until live.
  const [countdown, setCountdown] = useState("--:--:--");
  const startTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (!awaitOccurrence?.starts_at || !awaitOccurrence?.id) return;
    let fastPollIv: ReturnType<typeof setInterval> | null = null;

    const triggerStart = async () => {
      if (startTriggeredRef.current === awaitOccurrence.id) return;
      startTriggeredRef.current = awaitOccurrence.id;
      await supabase.rpc("start_occurrence", { _occurrence_id: awaitOccurrence.id });
      // Immediately invalidate so the modal disappears without waiting 10s
      qc.invalidateQueries({ queryKey: ["live-occ-anon", webinar?.id] });
      qc.invalidateQueries({ queryKey: ["next-occ", webinar?.id] });
      if (t) qc.invalidateQueries({ queryKey: ["reg-occ", slug, t] });
      // Fast-poll every 2s until liveOccurrence appears (stops after 30s)
      fastPollIv = setInterval(() => {
        qc.invalidateQueries({ queryKey: ["live-occ-anon", webinar?.id] });
      }, 2000);
      setTimeout(() => { if (fastPollIv) clearInterval(fastPollIv); }, 30000);
    };

    const tick = () => {
      const ms = new Date(awaitOccurrence.starts_at).getTime() - Date.now();
      if (ms <= 0) {
        setCountdown("00:00:00");
        triggerStart();
        return;
      }
      const h = Math.floor(ms / 3600000);
      const m = Math.floor((ms % 3600000) / 60000);
      const s = Math.floor((ms % 60000) / 1000);
      setCountdown(`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`);
    };
    tick();
    const iv = setInterval(tick, 1000);
    return () => {
      clearInterval(iv);
      if (fastPollIv) clearInterval(fastPollIv);
    };
  }, [awaitOccurrence?.id, awaitOccurrence?.starts_at]);

  // Only use live_started_at when the occurrence is actually live
  const liveStartedAt =
    (liveOccToPlay?.live_started_at ?? null)
    ?? (!(webinar as any)?.is_automated && isSimulated ? webinar?.live_started_at : null);
  const [videoTime, setVideoTime] = useState<number | null>(null);
  useEffect(() => {
    if (!liveStartedAt || !isSimulated || sessionEnded) { setVideoTime(null); return; }
    const tick = () =>
      setVideoTime(Math.max(0, Math.floor((Date.now() - new Date(liveStartedAt).getTime()) / 1000)));
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [liveStartedAt, isSimulated, sessionEnded]);

  // Actual player position (from Mux/YouTube). The chat syncs to THIS rather
  // than wall-clock, so reactions never run ahead of the buffering video.
  // Falls back to wall-clock videoTime until the player reports a position.
  const [playerTime, setPlayerTime] = useState<number | null>(null);
  useEffect(() => { if (sessionEnded) setPlayerTime(null); }, [sessionEnded]);
  // A different showing means a different point in the video; drop the old
  // player's position so the chat doesn't stay where the last showing ended.
  useEffect(() => { setPlayerTime(null); }, [liveOccToPlay?.id]);
  const chatVideoTime = playerTime ?? videoTime;

  // Only show Pay Now while the session is actively playing — not during pre-show countdown
  const isSessionLive = !sessionEnded && (webinar?.is_automated
    ? !!liveOccToPlay
    : webinar?.status === "live");

  // Show the Pay Now button when the host has it enabled OR the auto-show time
  // has elapsed. The auto-show is computed here (client-side, from elapsed video
  // time) so it works on automated webinars where no host studio is open to
  // flip the enabled flag.
  const payAutoMinutes = (webinar as any)?.pay_button_auto_minutes as number | null | undefined;
  const payAutoReached = payAutoMinutes != null && videoTime != null && videoTime >= payAutoMinutes * 60;
  // Automated webinars with an auto-show time go by each viewer's own point in
  // the video only. Showings overlap (one every 5 minutes), so the webinar-wide
  // "show now" switch put the offer in front of people a few minutes in.
  const payByOwnTimeOnly = !!webinar?.is_automated && payAutoMinutes != null;
  const showPayButton =
    isSessionLive &&
    !!(webinar as any)?.pay_button_url &&
    (payAutoReached || (!payByOwnTimeOnly && !!(webinar as any)?.pay_button_enabled));

  const viewerCount = useViewerCount(webinar?.id, isSessionLive);
  // Paid simulated-viewer boost layered on top of the real presence count.
  const simulatedNow = simulatedViewerCount(
    (webinar as any)?.simulated_viewers ?? 0,
    isSessionLive ? videoTime : null,
    seedFromId(webinar?.id),
  );
  const displayViewers = viewerCount + simulatedNow;
  // Reactions belong to one session: the showing for automated webinars, the
  // current run of a one-off.
  const w = webinar as any;
  const reactions = useReactions({
    webinarId: w?.id,
    sessionKey: !isSessionLive ? null : w?.is_automated ? (liveOccToPlay?.id ?? null) : (w?.live_started_at ?? null),
    audience: simulatedNow,
  });
  // Watch time for the attendance report: same session as the reactions.
  useWatchTracking({
    joinToken: t,
    sessionKey: !isSessionLive ? null : w?.is_automated ? (liveOccToPlay?.id ?? null) : (w?.live_started_at ?? null),
    kind: "live",
    active: isSessionLive,
    position: chatVideoTime ?? (w?.live_started_at ? (Date.now() - new Date(w.live_started_at).getTime()) / 1000 : 0),
  });
  // LiveKit attendees still need a join token; simulated live is open.
  const canFetchToken = !!webinar && !isSimulated && !!t;

  const { data, isLoading: loadingToken, error: tokenError } = useQuery({
    queryKey: ["lk-att", slug, t],
    enabled: canFetchToken,
    queryFn: () => fetchToken({ data: { slug, joinToken: t! } }),
    staleTime: 1000 * 60 * 30,
    retry: false,
  });

  // A failed background refresh (phone or Wi-Fi dropping for a moment) keeps
  // the data already loaded: only an error with nothing to show replaces the
  // room, and then in plain words rather than Safari's "TypeError: Load failed".
  const error = (webinarError && !webinar ? webinarError : null) || tokenError;
  const isNetworkError = !!error && /load failed|failed to fetch|networkerror|network request failed/i.test((error as Error).message);
  // The session lookups failed (offline) and there's nothing loaded yet.
  const offline = (regFailed && regInfo === undefined) || (nextFailed && nextOccurrence === undefined) || (liveOccFailed && liveOccurrence === undefined);
  if (error) {
    const msg = (error as Error).message;
    if (msg.includes("Invalid")) throw notFound();
  }

  const isLoading = loadingWebinar || (canFetchToken && loadingToken);
  // Shares the showing this viewer is watching (never their personal token).
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/w/${slug}${isSimulated ? "/live" : ""}${isSimulated && webinar?.is_automated && liveOccToPlay ? `?occ=${liveOccToPlay.id}` : ""}`
      : "";

  // Non-simulated webinars require a join token. Surface a clear message.
  if (!loadingWebinar && webinar && !isSimulated && !t) {
    return (
      <div className="grid min-h-screen place-items-center p-6 text-center text-muted-foreground">
        <div>
          <p>This webinar requires a personal join link.</p>
          <Link to="/w/$slug" params={{ slug }} className="mt-3 inline-block text-primary underline">
            Register to get yours
          </Link>
        </div>
      </div>
    );
  }
  const title = webinar?.title ?? data?.title;

  const payLabel = ((webinar as any)?.pay_button_label as string | null) || "Pay Now";
  const payHref = (webinar as any)?.pay_button_url
    ? (/^https?:\/\//i.test((webinar as any).pay_button_url) ? (webinar as any).pay_button_url : `https://${(webinar as any).pay_button_url}`)
    : null;

  return (
    // Phones: the page scrolls, with the video at its natural 16:9 size and the
    // reactions, offer and chat stacked under it. Desktop: one fixed screen.
    <div className="flex min-h-[100dvh] flex-col p-2 font-display md:h-[100dvh] md:p-5" style={{ background: "var(--gradient-hero)" }}>
      <div className="mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 flex-col rounded-[28px] border border-border bg-card/40 p-3 shadow-card md:p-5">
      <header className="flex items-center gap-3 px-1 pb-3 md:pb-4">
        <Link
          to="/w/$slug"
          params={{ slug }}
          aria-label="Back"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        {isSessionLive && (
          <span className="shrink-0 rounded-full bg-live px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.18em] text-live-foreground">● LIVE</span>
        )}
        {title && <h1 className="min-w-0 truncate text-base font-bold tracking-tight md:text-xl">{title}</h1>}
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {isSessionLive && displayViewers > 0 && (
            <span className="font-mono text-[11px] tracking-[0.2em] text-muted-foreground">
              {displayViewers.toLocaleString()}<span className="hidden sm:inline"> WATCHING</span>
            </span>
          )}
          {webinar && (
            <div className="hidden sm:block">
              <ShareButton
                url={shareUrl}
                title={webinar.title}
                text={`Watching live: ${webinar.title}`}
              />
            </div>
          )}
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:gap-4">
        <div className="flex min-h-0 flex-col gap-3 md:flex-1">
        <main className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl border border-border bg-black md:aspect-auto md:min-h-[200px] md:flex-1 md:shrink">
          {isLoading && (
            <div className="grid h-full place-items-center text-muted-foreground">
              Joining the webinar…
            </div>
          )}
          {error && (
            isNetworkError ? (
              <div className="grid h-full place-items-center p-6 text-center text-muted-foreground">
                <div>
                  <div className="text-base font-semibold text-foreground">Can't reach the webinar</div>
                  <div className="mt-1 text-sm">Check your internet connection. This page reconnects on its own.</div>
                </div>
              </div>
            ) : (
              <div className="grid h-full place-items-center text-destructive">
                {(error as Error).message}
              </div>
            )
          )}
          {/* Automated webinar — video plays when a live occurrence exists */}
          {!isLoading && !error && webinar?.is_automated && (
            <>
              {liveOccToPlay && (
                // Keyed by showing: when one ends and the next starts in an open
                // tab, the player starts fresh instead of staying on "Session ended".
                isMux ? (
                  <MuxStage key={liveOccToPlay.id} playbackId={(webinar as any).mux_playback_id} title={webinar!.title} startedAt={liveOccToPlay.starts_at} onEnded={() => handleEnded(liveOccToPlay.id)} onVideoTime={(t) => setPlayerTime(Math.floor(t))} />
                ) : isYouTube ? (
                  <YouTubeStage key={liveOccToPlay.id} url={webinar!.youtube_url!} title={webinar!.title} startedAt={liveOccToPlay.starts_at} onEnded={() => handleEnded(liveOccToPlay.id)} onVideoTime={(t) => setPlayerTime(Math.floor(t))} />
                ) : null
              )}

              {/* Countdown modal — overlays when not live */}
              {/* Wait for the registrant's session (and the next one) to load: on a slow
                  phone connection this showed "No upcoming sessions" meanwhile. */}
              {!liveOccToPlay && !sessionEnded && !loadingLiveOcc && !resolvingJoined && !loadingReg && !loadingNext && (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/80 backdrop-blur-sm">
                  <div className="mx-4 w-full max-w-sm rounded-2xl border border-border bg-card p-8 text-center shadow-2xl">
                    {awaitOccurrence ? (
                      <>
                        <div className="text-xs font-medium uppercase tracking-widest text-muted-foreground">{hasOwnOccurrence ? "Your session starts in" : "Next session starts in"}</div>
                        <div className="mt-4 font-mono text-5xl font-bold tracking-tight text-primary">{countdown}</div>
                        <div className="mt-3 text-sm text-muted-foreground">
                          {new Date(awaitOccurrence.starts_at).toLocaleString(undefined, {
                            weekday: "short", month: "short", day: "numeric",
                            hour: "2-digit", minute: "2-digit",
                          })}
                        </div>
                        <p className="mt-5 text-xs text-muted-foreground">
                          You'll be automatically connected when the session begins.
                        </p>
                      </>
                    ) : offline ? (
                      <>
                        <div className="text-base font-semibold">Reconnecting…</div>
                        <div className="mt-1 text-sm text-muted-foreground">Check your internet connection. This page reconnects on its own.</div>
                      </>
                    ) : hasOwnOccurrence && regInfo?.status === "ended" ? (
                      <>
                        <div className="text-base font-semibold">Your session has ended</div>
                        <div className="mt-1 text-sm text-muted-foreground">Sign up again to join the next one.</div>
                        <Link to="/w/$slug" params={{ slug }} className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                          Join the next session
                        </Link>
                      </>
                    ) : (
                      <>
                        <div className="text-base font-semibold">No upcoming sessions</div>
                        <div className="mt-1 text-sm text-muted-foreground">Check back later or contact the host.</div>
                      </>
                    )}
                  </div>
                </div>
              )}

              {sessionEnded && (
                <div className="grid h-full place-items-center text-muted-foreground">
                  Session ended — thank you for watching!
                </div>
              )}
            </>
          )}
          {/* One-off webinar with a recorded video: it plays only while the
              webinar is live. A start time left over from an earlier session
              must never start it early. */}
          {!isLoading && !error && !webinar?.is_automated && isSimulated && webinar && (
            (webinar as any).status === "live" ? (
              isMux ? (
                <MuxStage playbackId={(webinar as any).mux_playback_id} title={webinar.title} startedAt={webinar.live_started_at} onVideoTime={(t) => setPlayerTime(Math.floor(t))} />
              ) : (
                <YouTubeStage url={webinar.youtube_url!} title={webinar.title} startedAt={webinar.live_started_at} onVideoTime={(t) => setPlayerTime(Math.floor(t))} />
              )
            ) : (
              <OneOffWaiting status={(webinar as any).status} scheduledAt={(webinar as any).scheduled_at ?? null} />
            )
          )}
          {!isLoading && !error && !webinar?.is_automated && !isSimulated && data && (
            <JoinGateLiveStage url={data.url} token={data.token} title={data.title ?? title ?? ""} />
          )}
          {webinar && isSessionLive && <HandoutsWidget webinarId={webinar.id} positionSeconds={chatVideoTime} />}
          {reactions.enabled && <ReactionFloats floats={reactions.floats} />}
        </main>
        {reactions.enabled && <ReactionBar onReact={reactions.react} />}
        {showPayButton && payHref && (
          <OfferBar
            title={offer?.pay_offer_title?.trim() || webinar!.title}
            note={offer?.pay_offer_note?.trim() || null}
            label={payLabel}
            href={payHref}
            onClick={() => trackWebinarEvent(slug, "InitiateCheckout")}
          />
        )}
        </div>
        {webinar && isSessionLive && <ChatPanel
          variant="card"
          webinarId={webinar.id}
          hostId={(webinar as any).host_id}
          videoTime={chatVideoTime}
          since={!isSimulated ? (regInfo?.starts_at ?? webinar.live_started_at) : null}
          joinToken={t ?? null}
        />}
      </div>
      </div>
    </div>
  );
}

// The offer under the video, shown once the Pay Now moment arrives.
function OfferBar({ title, note, label, href, onClick }: { title: string; note: string | null; label: string; href: string; onClick: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-border bg-background/70 px-4 py-3 duration-500 animate-in fade-in slide-in-from-bottom-2 md:px-6 md:py-4">
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-bold tracking-tight md:text-lg">{title}</div>
        {note && <div className="truncate text-sm text-muted-foreground">{priceLine(note)}</div>}
      </div>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        onClick={onClick}
        className="shrink-0 rounded-xl bg-primary px-6 py-3 text-base font-semibold text-white shadow-glow transition hover:brightness-110 active:scale-[0.98] md:px-9 md:py-3.5"
      >
        {label}
      </a>
    </div>
  );
}

// Attendee-facing downloads: a floating pill over the video that opens the
// handouts the host attached. Renders nothing when there are none.
function HandoutsWidget({ webinarId, positionSeconds }: { webinarId: string; positionSeconds: number | null }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ["attendee-handouts", webinarId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("webinar_handouts" as any)
        .select("id,label,file_path,show_at_minutes")
        .eq("webinar_id", webinarId)
        .order("show_at_minutes", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; label: string; file_path: string; show_at_minutes: number }[];
    },
    refetchInterval: 60_000,
  });
  // Reveal a handout once the webinar reaches its scheduled minute. With no
  // video timeline (real live), show everything.
  const pos = positionSeconds == null ? Infinity : positionSeconds;
  const items = (data ?? []).filter((h) => (h.show_at_minutes ?? 0) * 60 <= pos);
  if (items.length === 0) return null;
  const url = (p: string) => supabase.storage.from("handouts").getPublicUrl(p).data.publicUrl;

  return (
    <div className="pointer-events-auto absolute right-3 top-3 z-30">
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-black/90"
      >
        <Paperclip className="h-3.5 w-3.5" /> Downloads ({items.length})
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-xs font-semibold text-foreground">Downloads</span>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground"><XIcon className="h-3.5 w-3.5" /></button>
          </div>
          <div className="max-h-64 overflow-y-auto">
            {items.map((h) => (
              <a key={h.id} href={url(h.file_path)} target="_blank" rel="noreferrer"
                className="flex items-center gap-2 border-b border-border/50 px-3 py-2.5 text-sm text-foreground last:border-0 hover:bg-muted/50">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{h.label}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Shown in place of a one-off webinar's video until the host goes live. The
// room refetches the webinar every 15s, so the video appears on its own.
function OneOffWaiting({ status, scheduledAt }: { status: string; scheduledAt: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  if (status === "ended") {
    return <div className="grid h-full place-items-center text-muted-foreground">Session ended — thank you for watching!</div>;
  }

  const ms = scheduledAt ? new Date(scheduledAt).getTime() - now : 0;
  const days = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const clock = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <div className="mx-4 w-full max-w-sm rounded-2xl border border-border bg-card p-8 text-center shadow-2xl">
        {ms > 0 ? (
          <>
            <div className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Session starts in</div>
            <div className={`mt-4 whitespace-nowrap font-mono font-bold tracking-tight text-primary ${days > 0 ? "text-2xl sm:text-4xl" : "text-3xl sm:text-5xl"}`}>
              {days > 0 && <span>{days}d </span>}{clock}
            </div>
            <div className="mt-3 text-sm text-muted-foreground">
              {new Date(scheduledAt!).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            </div>
          </>
        ) : (
          <div className="text-base font-semibold">Starting soon</div>
        )}
        <p className="mt-5 text-xs text-muted-foreground">Keep this page open. The session appears here as soon as it starts.</p>
      </div>
    </div>
  );
}
