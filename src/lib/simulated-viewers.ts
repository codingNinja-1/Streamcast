// Paid "simulated viewers" boost for the live viewer-count badge. Layers on top
// of the real presence count with a natural ramp + gentle fluctuation so the
// number never looks frozen. Pure and deterministic in (target, videoTime, seed)
// so all attendees on a showing see roughly the same value.

// Cheap stable hash of a webinar id → a seed, so different webinars fluctuate
// out of phase with each other.
export function seedFromId(id: string | undefined | null): number {
  if (!id) return 0;
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h % 1000) / 100; // 0..10, a phase offset
}

const RAMP_SECONDS = 90;
const RAMP_FLOOR = 0.2; // start at ~20% of target

export function simulatedViewerCount(
  target: number,
  videoTimeSec: number | null | undefined,
  seed: number,
): number {
  if (!target || target <= 0 || videoTimeSec == null || videoTimeSec < 0) return 0;

  // Ramp from RAMP_FLOOR up to 1.0 over the first RAMP_SECONDS ("viewers joining").
  const ramp = Math.min(1, RAMP_FLOOR + (1 - RAMP_FLOOR) * (videoTimeSec / RAMP_SECONDS));

  // Two out-of-phase sine waves → a slow drift of ~±5%, never a flat line.
  const t = videoTimeSec;
  const wobble = 1 + 0.04 * Math.sin(t / 17 + seed) + 0.02 * Math.sin(t / 7 + seed * 2);

  return Math.max(0, Math.round(target * ramp * wobble));
}
