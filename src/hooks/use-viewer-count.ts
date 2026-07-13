import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// Tracks live viewer count for a webinar via Supabase Realtime Presence.
// Pass track=true from attendee pages (so they're counted), track=false from
// the host studio (host watches the count but isn't one of the viewers).
export function useViewerCount(webinarId: string | undefined, track: boolean): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!webinarId) return;
    const presenceKey = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    const channel = supabase.channel(`viewers:${webinarId}`, {
      config: { presence: { key: presenceKey } },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        setCount(Object.keys(state).length);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED" && track) {
          await channel.track({ online_at: new Date().toISOString() });
        }
      });

    return () => { supabase.removeChannel(channel); };
  }, [webinarId, track]);

  return count;
}
