// Automatic reactions for the webinar room, layered on top of real taps the
// same way simulated viewers sit on top of the real viewer count. Pure and
// deterministic in (viewers, videoTime, seed), so everyone on a showing sees
// the same counts, and they only ever go up.

export const REACTIONS = ["❤️", "👍", "🔥", "👏", "😂", "😮"] as const;
export type Reaction = (typeof REACTIONS)[number];

// How the automatic reactions split across the emojis.
const WEIGHTS = [0.32, 0.26, 0.2, 0.12, 0.06, 0.04];

// Counts per emoji (in REACTIONS order) after `videoTimeSec` of the session.
// A quick burst while people arrive and say hello, then a slow build to about
// one reaction per two simulated viewers an hour in.
export function simulatedReactionCounts(
  viewers: number,
  videoTimeSec: number | null | undefined,
  seed: number,
): number[] {
  if (!viewers || viewers <= 0 || videoTimeSec == null || videoTimeSec < 0) return WEIGHTS.map(() => 0);
  const t = videoTimeSec;
  const total = viewers * (0.12 * (1 - Math.exp(-t / 120)) + 0.5 * (1 - Math.exp(-t / 2400)));
  // A per-webinar tilt so every room doesn't show the same proportions.
  return WEIGHTS.map((w, i) => Math.floor(total * w * (1 + 0.15 * Math.sin(seed + i * 1.7))));
}
