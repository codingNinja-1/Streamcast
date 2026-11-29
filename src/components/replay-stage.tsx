import MuxPlayer from "@mux/mux-player-react";
import { useRef } from "react";

// On-demand replay player: unlike MuxStage (wall-clock-locked, controls
// hidden), viewers control playback — the current playhead is lifted up via
// onVideoTime so the chat panel can replay messages in sync with seeking.
export function ReplayStage({
  playbackId,
  title,
  onVideoTime,
}: {
  playbackId: string;
  title?: string;
  onVideoTime?: (seconds: number) => void;
}) {
  const playerRef = useRef<any>(null);

  function handleTimeUpdate() {
    const t = playerRef.current?.currentTime;
    if (typeof t === "number" && onVideoTime) onVideoTime(Math.floor(t));
  }

  return (
    // absolute inset-0, not h-full: on phones the replay page's video area only
    // has a min-height, so h-full resolved to 0 and the size-contained player
    // collapsed to 0x0 (a black screen).
    <div className="absolute inset-0 grid place-items-center bg-black" style={{ containerType: "size" }}>
      <div className="relative" style={{ aspectRatio: "16/9", width: "min(100cqw, calc(100cqh * 16 / 9))" }}>
        <MuxPlayer
          ref={playerRef}
          playbackId={playbackId}
          streamType="on-demand"
          title={title}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
          }}
          onTimeUpdate={handleTimeUpdate}
        />
      </div>
    </div>
  );
}
