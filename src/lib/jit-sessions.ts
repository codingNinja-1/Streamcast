// "Every 5 minutes" automated webinars (recurrence { type: "jit", every: 5 }):
// the database keeps the next half hour of sessions on the clock
// (8:50, 8:55, 9:00…) and the registration page / embed always offer the next
// one at least LEAD_MS away, with no session picker.

const LEAD_MS = 2 * 60_000;

export function isJit(w: { recurrence?: unknown } | null | undefined) {
  return (w?.recurrence as { type?: string } | null | undefined)?.type === "jit";
}

// The session a visitor arriving at `now` signs up for.
export function nextJitSession<T extends { starts_at: string }>(sessions: T[], now: number): T | undefined {
  return sessions.find((s) => new Date(s.starts_at).getTime() - now >= LEAD_MS);
}
