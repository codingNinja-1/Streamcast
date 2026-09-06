import { useEffect, useRef, useState } from "react";
import { parseYouTubeId } from "@/lib/youtube";

export function YouTubeStage({
  url,
  title,
  startedAt,
  onEnded,
  onVideoTime,
}: {
  url: string;
  title?: string;
  startedAt?: string | null;
  onEnded?: () => void;
  // Reports the video's ACTUAL playback position (seconds) so the chat can
  // sync to what's really on screen rather than to wall-clock, which the
  // YouTube player lags behind while buffering.
  onVideoTime?: (sec: number) => void;
}) {
  const id = parseYouTubeId(url);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [muted, setMuted] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [ended, setEnded] = useState(false);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSeekedRef = useRef(false);
  const endedRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const onVideoTimeRef = useRef(onVideoTime);
  onVideoTimeRef.current = onVideoTime;

  // Snap the iframe back to the live wall-clock position and resume. Locking the
  // phone or backgrounding the tab pauses the player; on return it would resume
  // where it stopped, but a live stream has moved on. Called on tab-refocus and
  // on any unexpected pause.
  function resyncLive() {
    if (!startedAt || !hasSeekedRef.current || endedRef.current) return;
    const w = iframeRef.current?.contentWindow;
    if (!w) return;
    const want = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
    w.postMessage(JSON.stringify({ event: "command", func: "seekTo", args: [want, true] }), "*");
    w.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*");
  }

  // Rough start position for the iframe URL (buffers the right segment)
  const [startSec] = useState(() => {
    if (!startedAt) return 0;
    const diff = Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000);
    return diff > 0 ? diff : 0;
  });

  useEffect(() => {
    // Hard fallback — reveal after 15s if postMessage never fires
    const fallback = setTimeout(() => setRevealed(true), 15000);

    const onMessage = (e: MessageEvent) => {
      try {
        const data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (data?.event === "onStateChange") {
          if (data.info === 1) {
            // Precision seek on first play — recalculate at this moment so
            // iframe loading time doesn't throw off the sync anchor.
            // The poster is still covering the player, so the seek is invisible.
            if (!hasSeekedRef.current && startedAt) {
              hasSeekedRef.current = true;
              const fresh = Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
              iframeRef.current?.contentWindow?.postMessage(
                JSON.stringify({ event: "command", func: "seekTo", args: [fresh, true] }),
                "*"
              );
            }
            clearTimeout(fallback);
            if (revealTimer.current) clearTimeout(revealTimer.current);
            // Wait 4 s after playback starts — enough for YouTube's intro overlay to fade
            revealTimer.current = setTimeout(() => setRevealed(true), 4000);
          } else if (data.info === 0) {
            // Video ended — re-cover with overlay and notify parent
            if (revealTimer.current) clearTimeout(revealTimer.current);
            clearTimeout(fallback);
            setRevealed(false);
            endedRef.current = true;
            setEnded(true);
            onEndedRef.current?.();
          } else if (data.info === 2) {
            // Paused. We block user clicks, so this is a background/OS pause —
            // jump back to the live position and resume.
            resyncLive();
          }
        } else if (data?.event === "infoDelivery" && typeof data.info?.currentTime === "number") {
          // YouTube streams the real playback position ~4×/sec while playing;
          // feed it up so the chat tracks what's actually on screen.
          onVideoTimeRef.current?.(data.info.currentTime);
        }
      } catch { /* non-JSON messages from other iframes — ignore */ }
    };

    const onVis = () => { if (document.visibilityState === "visible") resyncLive(); };

    window.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onVis);
      clearTimeout(fallback);
      if (revealTimer.current) clearTimeout(revealTimer.current);
    };
  }, [startedAt]);

  function handleUnmute() {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: "unMute", args: [] }),
      "*"
    );
    setMuted(false);
  }

  if (!id) {
    return (
      <div className="grid h-full place-items-center text-destructive">
        Invalid YouTube URL
      </div>
    );
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const params = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    enablejsapi: "1",
    controls: "0",
    disablekb: "1",
    rel: "0",
    modestbranding: "1", // drop the YouTube logo
    playsinline: "1",
    fs: "0",
    color: "white",
    iv_load_policy: "3",
    cc_load_policy: "0",
    start: String(startSec),
    ...(origin ? { origin } : {}),
  });
  const src = `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
  const posterUrl = `https://img.youtube.com/vi/${id}/hqdefault.jpg`;

  return (
    <div className="relative grid h-full place-items-center bg-black">
      <div className="relative w-full max-w-6xl overflow-hidden" style={{ aspectRatio: "16/9" }}>

        {/*
          Scaled-up iframe inside an overflow-hidden box. The scale pushes
          YouTube's title bar (top) and any residual branding off the visible
          frame — the Presto/Plyr technique for a chrome-free look. Combined with
          controls:0 + pointer-events:none + modestbranding, no YouTube UI shows.
          Trade-off: ~9% of the frame edges are cropped, so keep key content
          (faces, slide text) away from the extreme edges. (For zero cropping,
          upload to Mux instead of using a YouTube link.)
        */}
        <iframe
          ref={iframeRef}
          src={src}
          title={title ?? "Live broadcast"}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          onLoad={() => {
            // Register for events: without this handshake YouTube never streams
            // `infoDelivery` (currentTime) back, so the chat can't sync to the
            // real playback position and falls back to wall-clock (runs ahead).
            iframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: "listening", id: id, channel: "widget" }),
              "*",
            );
          }}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            border: 0,
            transform: "scale(1.18)", // crop edges to hide YouTube chrome
            transformOrigin: "center center",
            pointerEvents: "none", // blocks all YouTube hover-triggered UI
          }}
        />

        {/*
          Poster overlay — covers YouTube's UI until the video is confirmed
          playing AND 4 s have passed (enough for the intro overlay to fade).
          Uses the real video thumbnail so it looks like natural buffering.
        */}
        <div
          className="absolute inset-0 transition-opacity duration-700"
          style={{
            zIndex: 10,
            opacity: revealed ? 0 : 1,
            pointerEvents: revealed ? "none" : "auto",
            backgroundImage: `url(${posterUrl})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60">
            {ended ? (
              <>
                <div className="text-2xl font-semibold text-white">Session ended</div>
                <div className="text-sm text-white/70">Thank you for watching</div>
              </>
            ) : (
              <>
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-white border-t-transparent" />
                <span className="text-sm font-medium text-white/80">Joining stream…</span>
              </>
            )}
          </div>
        </div>

        {/* Transparent click-shield — absorbs clicks so YouTube never pauses */}
        <div className="absolute inset-0" style={{ zIndex: 20 }} />

        {/* LIVE badge — hidden once the session ends */}
        {!ended && (
          <div
            className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-2.5 py-1 text-xs font-semibold text-white shadow"
            style={{ zIndex: 30 }}
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            LIVE
          </div>
        )}

        {/* Unmute button — only shown after poster fades */}
        {muted && revealed && (
          <button
            onClick={handleUnmute}
            className="pointer-events-auto absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-black/70 px-4 py-2 text-sm font-medium text-white backdrop-blur hover:bg-black/90"
            style={{ zIndex: 30 }}
          >
            🔇 Click to unmute
          </button>
        )}
      </div>
    </div>
  );
}
