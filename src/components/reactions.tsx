import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { REACTIONS, simulatedReactionCounts, type Reaction } from "@/lib/simulated-reactions";

// Emoji reactions in the webinar room. Counts are kept per session in
// webinar_reactions (so latecomers see the totals so far); the floating emoji
// reaches everyone else in the room over a Realtime broadcast. Automatic
// reactions from simulated-reactions.ts are added on top.

type Float = { id: number; emoji: string; left: number; drift: number };

const MAX_FLOATS = 30;
const MAX_AUTO_FLOATS_PER_TICK = 3;
// A fast tapper can send a handful a second; more than that is dropped here
// before it reaches the server's own limit.
const TAP_WINDOW_MS = 2000;
const MAX_TAPS_PER_WINDOW = 8;

export function useReactions({
  webinarId,
  sessionKey,
  simulatedViewers,
  videoTime,
  seed,
}: {
  webinarId: string | undefined;
  // The showing's occurrence id, or a one-off's live_started_at; null while
  // nothing is live, which turns reactions off.
  sessionKey: string | null;
  simulatedViewers: number;
  videoTime: number | null;
  seed: number;
}) {
  const [real, setReal] = useState<Record<string, number>>({});
  const [floats, setFloats] = useState<Float[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const nextId = useRef(0);
  const taps = useRef<number[]>([]);

  const spawn = useCallback((emoji: string) => {
    const id = nextId.current++;
    const float = { id, emoji, left: 8 + Math.random() * 84, drift: Math.round((Math.random() - 0.5) * 80) };
    setFloats((f) => [...f.slice(-(MAX_FLOATS - 1)), float]);
    setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), 2500);
  }, []);

  // Totals so far for this session, refreshed now and then in case a
  // broadcast was missed.
  useEffect(() => {
    setReal({});
    if (!webinarId || !sessionKey) return;
    let cancelled = false;
    const load = async () => {
      const { data } = await supabase
        .from("webinar_reactions" as any)
        .select("emoji,count")
        .eq("webinar_id", webinarId)
        .eq("session_key", sessionKey);
      if (cancelled || !data) return;
      setReal(Object.fromEntries((data as unknown as { emoji: string; count: number }[]).map((r) => [r.emoji, r.count])));
    };
    load();
    const iv = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [webinarId, sessionKey]);

  // Other attendees' taps, as they happen.
  useEffect(() => {
    if (!webinarId || !sessionKey) return;
    const channel = supabase
      .channel(`reactions:${webinarId}`)
      .on("broadcast", { event: "react" }, ({ payload }) => {
        const { emoji, session } = (payload ?? {}) as { emoji?: string; session?: string };
        if (session !== sessionKey || !emoji || !(REACTIONS as readonly string[]).includes(emoji)) return;
        setReal((c) => ({ ...c, [emoji]: (c[emoji] ?? 0) + 1 }));
        spawn(emoji);
      })
      .subscribe();
    channelRef.current = channel;
    return () => { channelRef.current = null; supabase.removeChannel(channel); };
  }, [webinarId, sessionKey, spawn]);

  const auto = useMemo(
    () => simulatedReactionCounts(simulatedViewers, sessionKey ? videoTime : null, seed),
    [simulatedViewers, sessionKey, videoTime, seed],
  );

  // Float the automatic reactions as their counts tick up. The first reading
  // after joining is skipped, so a latecomer doesn't get a burst of the lot.
  const prevAuto = useRef<number[] | null>(null);
  useEffect(() => {
    const prev = prevAuto.current;
    prevAuto.current = auto;
    if (!prev) return;
    let budget = MAX_AUTO_FLOATS_PER_TICK;
    auto.forEach((n, i) => {
      for (let k = prev[i]; k < n && budget > 0; k++, budget--) spawn(REACTIONS[i]);
    });
  }, [auto, spawn]);
  useEffect(() => { prevAuto.current = null; }, [sessionKey]);

  const counts = useMemo(
    () => REACTIONS.map((e, i) => (real[e] ?? 0) + auto[i]),
    [real, auto],
  );

  const react = useCallback((emoji: Reaction) => {
    if (!webinarId || !sessionKey) return;
    const now = Date.now();
    taps.current = taps.current.filter((t) => now - t < TAP_WINDOW_MS);
    if (taps.current.length >= MAX_TAPS_PER_WINDOW) return;
    taps.current.push(now);

    setReal((c) => ({ ...c, [emoji]: (c[emoji] ?? 0) + 1 }));
    spawn(emoji);
    channelRef.current?.send({ type: "broadcast", event: "react", payload: { emoji, session: sessionKey } });
    supabase
      .rpc("add_reaction" as any, { _webinar_id: webinarId, _session_key: sessionKey, _emoji: emoji })
      .then(({ error }) => { if (error) console.warn("[reactions]", error.message); });
  }, [webinarId, sessionKey, spawn]);

  return { counts, floats, react, enabled: !!webinarId && !!sessionKey };
}

// Emojis rising over the video. Place inside the (relative) video container.
export function ReactionFloats({ floats }: { floats: Float[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: 40 }} aria-hidden>
      {floats.map((f) => (
        <span
          key={f.id}
          className="reaction-float absolute bottom-3 text-3xl drop-shadow md:text-4xl"
          style={{ left: `${f.left}%`, ["--drift" as string]: `${f.drift}px` }}
        >
          {f.emoji}
        </span>
      ))}
    </div>
  );
}

function shortCount(n: number) {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`;
}

// The row of reaction buttons under the video.
export function ReactionBar({ counts, onReact }: { counts: number[]; onReact: (emoji: Reaction) => void }) {
  const [lastTapped, setLastTapped] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <div className="grid grid-cols-6 gap-2">
      {REACTIONS.map((emoji, i) => (
        <button
          key={emoji}
          type="button"
          aria-label={`React ${emoji}`}
          onClick={() => {
            onReact(emoji);
            setLastTapped(i);
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => setLastTapped(null), 700);
          }}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border bg-card/70 py-2 transition-transform active:scale-90 md:py-2.5 ${
            lastTapped === i ? "border-primary bg-primary/10" : "border-border hover:bg-accent"
          }`}
        >
          <span className="text-2xl leading-none md:text-[1.7rem]">{emoji}</span>
          <span className="h-4 text-xs tabular-nums text-muted-foreground">{counts[i] > 0 ? shortCount(counts[i]) : ""}</span>
        </button>
      ))}
    </div>
  );
}
