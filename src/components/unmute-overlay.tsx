import { VolumeX } from "lucide-react";

// Shown over a muted stage video until the viewer turns the sound on. Browsers
// only allow sound after a click, so the whole video is blurred behind one
// clear button; clicking anywhere on it unmutes.
export function UnmuteOverlay({ onUnmute }: { onUnmute: () => void }) {
  return (
    <button
      type="button"
      onClick={onUnmute}
      aria-label="Click to unmute"
      className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-md"
      style={{ zIndex: 30 }}
    >
      <span className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-black shadow-lg transition-transform hover:scale-105 sm:text-base">
        <VolumeX className="h-5 w-5" /> Click to unmute
      </span>
    </button>
  );
}
