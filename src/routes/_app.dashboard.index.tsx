import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus, Calendar, ExternalLink, Radio } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { StatusBadge, formatScheduled } from "@/components/webinar-status";

export const Route = createFileRoute("/_app/dashboard/")({
  component: Dashboard,
});

function Dashboard() {
  const { user } = useAuth();

  const { data: webinars, isLoading } = useQuery({
    queryKey: ["webinars", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("webinars")
        .select("*")
        .eq("host_id", user!.id)
        .order("scheduled_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  // Automated webinars' status/scheduled_at on the row are stale — derive from
  // their nearest live/scheduled occurrence instead (same fix as the detail page).
  const automatedIds = (webinars ?? []).filter((w) => (w as any).is_automated).map((w) => w.id);
  const { data: nextOccByWebinar } = useQuery({
    queryKey: ["dashboard-next-occs", automatedIds],
    enabled: automatedIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id, webinar_id, starts_at, status")
        .in("webinar_id", automatedIds)
        .in("status", ["live", "scheduled"])
        .gte("starts_at", new Date(Date.now() - 5 * 60 * 1000).toISOString())
        .order("starts_at", { ascending: true });
      const map: Record<string, { starts_at: string; status: string }> = {};
      for (const occ of data ?? []) {
        const existing = map[occ.webinar_id];
        if (!existing || (existing.status !== "live" && occ.status === "live")) {
          map[occ.webinar_id] = occ;
        }
      }
      return map;
    },
    refetchInterval: 15000,
  });

  // Currently-running sessions: automated webinars with a live occurrence, or
  // one-off webinars whose own status is live.
  const liveWebinars = (webinars ?? []).filter((w) =>
    (w as any).is_automated ? nextOccByWebinar?.[w.id]?.status === "live" : w.status === "live",
  );

  return (
    <div className="w-full p-6 md:p-8">
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Your webinars</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Schedule, manage, and broadcast live sessions.
          </p>
        </div>
        <Link to="/dashboard/new">
          <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            <Plus className="mr-1 h-4 w-4" /> New webinar
          </Button>
        </Link>
      </div>

      {liveWebinars.length > 0 && (
        <div className="mb-8">
          <h2 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> Live now
          </h2>
          <div className="grid gap-3">
            {liveWebinars.map((w) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/5 p-4"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{w.title}</div>
                  <div className="text-xs text-muted-foreground">Session in progress · {w.duration_min} min</div>
                </div>
                <Link
                  to="/dashboard/webinars/$id/live"
                  params={{ id: w.id }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
                >
                  <Radio className="h-4 w-4" /> Enter
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="grid place-items-center py-20 text-muted-foreground">Loading…</div>
      ) : !webinars?.length ? (
        <EmptyState />
      ) : (
        <div className="grid gap-3 2xl:grid-cols-2">
          {webinars.map((w) => {
            const nextOcc = (w as any).is_automated ? nextOccByWebinar?.[w.id] : null;
            const displayStatus = nextOcc ? (nextOcc.status === "live" ? "live" : "scheduled") : w.status;
            const displayScheduledAt = nextOcc ? nextOcc.starts_at : w.scheduled_at;
            return (
              <Link
                key={w.id}
                to="/dashboard/webinars/$id"
                params={{ id: w.id }}
                className="group rounded-xl border border-border bg-card p-5 shadow-card transition-colors hover:border-primary/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 flex items-center gap-2">
                      <StatusBadge status={displayStatus} scheduledAt={displayScheduledAt} />
                    </div>
                    <h3 className="truncate text-lg font-medium">{w.title}</h3>
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatScheduled(displayScheduledAt)} · {w.duration_min} min
                    </p>
                  </div>
                  <ExternalLink className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/50 p-16 text-center">
      <h3 className="text-lg font-medium">No webinars yet</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
        Create your first webinar to get a public registration page and a live broadcast room.
      </p>
      <Link to="/dashboard/new" className="mt-6 inline-block">
        <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
          <Plus className="mr-1 h-4 w-4" /> Create webinar
        </Button>
      </Link>
    </div>
  );
}
