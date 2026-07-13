import MuxPlayer from "@mux/mux-player-react";
import { useRef, useState } from "react";

export function MuxStage({
  playbackId,
  title,
  startedAt,
  onEnded,
}: {
  playbackId: string;
  title?: string;
  startedAt?: string | null;
  onEnded?: () => void;
}) {
  const playerRef = useRef<any>(null);
  const [muted, setMuted] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [ended, setEnded] = useState(false);
  const seekedRef = useRef(false);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const startSec = startedAt
    ? Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000))
    : 0;

  function handlePlaying() {
    // Precise re-seek on first play — corrects for buffering/load time
    if (!seekedRef.current) {
      seekedRef.current = true;
      if (startedAt && playerRef.current) {
        const fresh = Math.max(
          0,
          Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000)
        );
        playerRef.current.currentTime = fresh;
      }
    }
    setRevealed(true);
  }

  function handleEnded() {
    setRevealed(false);
    setEnded(true);
    onEndedRef.current?.();
  }

  function handleUnmute() {
    if (playerRef.current) playerRef.current.muted = false;
    setMuted(false);
  }

  return (
    <div className="relative grid h-full place-items-center bg-black">
      <div className="relative w-full max-w-6xl" style={{ aspectRatio: "16/9" }}>

        <MuxPlayer
          ref={playerRef}
          playbackId={playbackId}
          streamType="on-demand"
          autoPlay="muted"
          muted
          controls={false}
          startTime={startSec}
          title={title}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            // Removes controls from Mux Player's shadow DOM completely
            "--controls": "none",
            "--seek-backward-button": "none",
            "--seek-forward-button": "none",
          } as React.CSSProperties}
          onPlaying={handlePlaying}
          onEnded={handleEnded}
        />

        {/* Loading / ended overlay */}
        <div
          className="absolute inset-0 bg-black transition-opacity duration-500"
          style={{ zIndex: 10, opacity: revealed ? 0 : 1, pointerEvents: revealed ? "none" : "auto" }}
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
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

        {/* Click shield — prevents accidental pause */}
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

        {/* Unmute button */}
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
