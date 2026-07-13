import { format, formatDistanceToNow, isPast } from "date-fns";
import type { Database } from "@/integrations/supabase/types";

type Status = Database["public"]["Enums"]["webinar_status"];

export function StatusBadge({ status, scheduledAt }: { status: Status; scheduledAt: string }) {
  const isLive = status === "live";
  const map: Record<Status, { label: string; cls: string }> = {
    draft: { label: "Draft", cls: "bg-muted text-muted-foreground" },
    scheduled: { label: "Scheduled", cls: "bg-primary/15 text-primary" },
    live: { label: "Live", cls: "bg-live text-live-foreground" },
    ended: { label: "Ended", cls: "bg-secondary text-secondary-foreground" },
    canceled: { label: "Canceled", cls: "bg-destructive/15 text-destructive" },
  };
  const m = map[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${m.cls}`}>
      {isLive && <span className="h-1.5 w-1.5 rounded-full bg-live-foreground pulse-live" />}
      {m.label}
      {status === "scheduled" && (
        <span className="text-muted-foreground/80">
          · {isPast(new Date(scheduledAt)) ? "overdue" : formatDistanceToNow(new Date(scheduledAt), { addSuffix: true })}
        </span>
      )}
    </span>
  );
}

export function formatScheduled(date: string) {
  return format(new Date(date), "EEE, MMM d · h:mm a");
}
