// Automatic reactions for the webinar room: a steady stream of emojis floating
// over the video while a session is live, on top of the real taps. They come
// from the simulated viewers only, so a webinar without any gets none, and
// the stream gets busier the more there are. Nothing is counted or stored;
// it's just what people see.

export const REACTIONS = ["❤️", "👍", "🔥", "👏", "😮"] as const;
export type Reaction = (typeof REACTIONS)[number];

// How the automatic reactions split across the emojis.
const WEIGHTS = [0.34, 0.28, 0.2, 0.13, 0.05];

export function pickReaction(): Reaction {
  let r = Math.random();
  for (let i = 0; i < WEIGHTS.length; i++) {
    r -= WEIGHTS[i];
    if (r <= 0) return REACTIONS[i];
  }
  return REACTIONS[0];
}

// Emojis per second for `audience` simulated viewers: none without any,
// roughly one a second at 100, and capped
// at three a second so a big room doesn't bury the video.
function ratePerSecond(audience: number) {
  return audience > 0 ? Math.min(3, 0.25 + audience / 150) : 0;
}

// Milliseconds until the next automatic emoji. Random (exponential) gaps so
// the stream feels natural rather than metronomic.
export function nextAutoDelayMs(audience: number) {
  // No simulated viewers (yet): check back shortly in case the count rises.
  if (ratePerSecond(audience) === 0) return 2000;
  const mean = 1000 / ratePerSecond(audience);
  return Math.max(150, -Math.log(1 - Math.random()) * mean);
}

// How many emojis go up together: usually one, now and then a little burst,
// as if a few people reacted to the same moment.
export function autoBurstSize() {
  const r = Math.random();
  return r < 0.08 ? 3 + Math.floor(Math.random() * 3) : r < 0.25 ? 2 : 1;
}
