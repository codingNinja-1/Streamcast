// "Today, 5:10 PM WAT" / "Tomorrow, 9:00 AM WAT" / "Wed 2 Dec, 7:00 PM WAT",
// in the webinar's time zone, saying which zone it is.
// Pass mounted=false during server render: the server copy is cached, so
// "Today" could be stale, and without a webinar zone we fall back to UTC so
// server and client agree.
export function formatSessionTime(iso: string, timezone: string | null | undefined, mounted: boolean) {
  const tz = timezone || (mounted ? undefined : "UTC");
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }).format(d);
  const today = mounted ? day(new Date()) : null;
  const tomorrow = mounted ? day(new Date(Date.now() + 86_400_000)) : null;
  const date = day(d) === today ? "Today"
    : day(d) === tomorrow ? "Tomorrow"
    : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(d);
  const when = `${date}, ${time}`;
  return tz ? `${when} ${zoneLabel(tz, iso)}` : when;
}

// "WAT" for Lagos (browsers often say "GMT+1"); otherwise the browser's short name.
export function zoneLabel(tz: string, iso: string) {
  if (tz === "Africa/Lagos") return "WAT";
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(iso)).find((x) => x.type === "timeZoneName")?.value ?? tz;
  } catch {
    return tz;
  }
}
