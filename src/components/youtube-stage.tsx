import { useEffect, useRef, useState } from "react";
import { parseYouTubeId } from "@/lib/youtube";

export function YouTubeStage({
  url,
  title,
  startedAt,
  onEnded,
}: {
  url: string;
  title?: string;
  startedAt?: string | null;
  onEnded?: () => void;
}) {
  const id = parseYouTubeId(url);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [muted, setMuted] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [ended, setEnded] = useState(false);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSeekedRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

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
            setEnded(true);
            onEndedRef.current?.();
          }
        }
      } catch { /* non-JSON messages from other iframes — ignore */ }
    };

    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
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
    playsinline: "1",
    fs: "0",
    iv_load_policy: "3",
    cc_load_policy: "0",
    start: String(startSec),
    ...(origin ? { origin } : {}),
  });
  const src = `https://www.youtube-nocookie.com/embed/${id}?${params.toString()}`;
  const posterUrl = `https://img.youtube.com/vi/${id}/hqdefault.jpg`;

  return (
    <div className="relative grid h-full place-items-center bg-black">
      <div className="relative w-full max-w-6xl" style={{ aspectRatio: "16/9" }}>

        {/* Full-size iframe — never scaled or cropped */}
        <iframe
          ref={iframeRef}
          src={src}
          title={title ?? "Live broadcast"}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            border: 0,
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
