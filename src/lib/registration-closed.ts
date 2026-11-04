// Whether a one-off webinar is over, so its registration form is closed. Same
// rule as public.one_off_has_ended (20261104200000), which register_for_webinar
// enforces: marked ended, or past its start plus duration (the actual start
// while it's live, so a late start keeps it open). Automated webinars close
// per session instead.
export function oneOffHasEnded(
  w: { is_automated: boolean; status: string; scheduled_at: string | null; live_started_at?: string | null; duration_min: number },
  now = Date.now(),
) {
  if (w.is_automated) return false;
  if (w.status === "ended") return true;
  const start = w.status === "live" && w.live_started_at ? w.live_started_at : w.scheduled_at;
  if (!start) return false;
  return now > new Date(start).getTime() + w.duration_min * 60_000;
}
