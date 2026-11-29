import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

// Reports watch time for a registrant (opened through their personal link)
// every 30 seconds while they're watching: the tab is visible and the session
// is playing. The server caps each report to the real time that passed
// (record_watch, 20261129120000_watch_time.sql). Best-effort: never gets in
// the way of watching.
const EVERY_MS = 30_000;

export function useWatchTracking({
  joinToken,
  sessionKey,
  kind,
  active,
  position,
}: {
  joinToken: string | null | undefined;
  // The showing (automated), the live run (one-off), or "replay".
  sessionKey: string | null | undefined;
  kind: "live" | "replay";
  // Watching right now: the session is live / the replay is playing.
  active: boolean;
  // Seconds into the video.
  position: number | null | undefined;
}) {
  const pos = useRef(0);
  pos.current = Math.max(0, Math.floor(position ?? 0));
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    if (!joinToken || !sessionKey) return;
    let last = Date.now();
    let watched = 0; // ms watched since the last report
    let sentOnce = false;

    const send = () => {
      const seconds = Math.round(watched / 1000);
      if (!seconds && sentOnce) return;
      watched = 0; sentOnce = true;
      void supabase.rpc("record_watch" as any, { _join_token: joinToken, _session_key: sessionKey, _kind: kind, _seconds: seconds, _position: pos.current })
        .then(({ error }) => { if (error) console.warn("[watch]", error.message); });
    };
    // Count time only while visible and playing.
    const tick = () => {
      const now = Date.now();
      if (activeRef.current && document.visibilityState === "visible") watched += now - last;
      last = now;
    };
    const iv = setInterval(() => { tick(); send(); }, EVERY_MS);
    const counter = setInterval(tick, 1000);
    const flush = () => { tick(); send(); };
    const onVis = () => { if (document.visibilityState === "hidden") flush(); else last = Date.now(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", flush);
    // First report shortly after joining, so a short visit still counts as attending.
    const first = setTimeout(() => { if (activeRef.current) { tick(); send(); } }, 5000);
    return () => {
      clearInterval(iv); clearInterval(counter); clearTimeout(first);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [joinToken, sessionKey, kind]);
}
