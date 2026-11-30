import { useEffect, useRef, useState } from "react";
import { Send, CornerDownRight, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// How long to hold an AI chat message back after its recorded moment. Each
// message carries its own delay: reply-per-sentence chat is stamped when its
// sentence finishes and saves 2s (typing time); older AI chat is stamped when
// the line it reacts to STARTS and has none, so it keeps the original 10s
// (sentence finishes ~4s + read-and-type ~6s). One shared value made one kind
// or the other run early.
const LEGACY_REACTION_DELAY_SECONDS = 10;
// Supabase returns at most 1,000 rows a request; an hour-long replay with a
// reply per sentence has more, so history loads in pages up to this cap.
const PAGE_SIZE = 1000;
const MAX_HISTORY = 5000;

type Message = {
  id: number;
  display_name: string;
  body: string;
  created_at: string;
  user_id: string | null;
  video_offset_seconds: number | null;
  reaction_delay_seconds?: number | null;
  is_ai?: boolean;
  reply_to_id?: number | null;
  // The host hid it from later showings (20261130170000_hide_chat_from_replays.sql).
  hidden_from_replay?: boolean | null;
};

export function ChatPanel({
  webinarId,
  hostId,
  videoTime,
  since,
  joinToken,
  variant = "sidebar",
}: {
  // "card": the attendee room's rounded panel. "sidebar": edge-to-edge column.
  variant?: "sidebar" | "card";
  webinarId: string;
  hostId?: string;
  // Seconds into the current video — drives replay chat reveal. null = live/non-video stream.
  videoTime?: number | null;
  // ISO timestamp — filters messages for non-simulated live streams only.
  since?: string | null;
  // Registrant join token — authorizes anonymous attendees to post via the RPC.
  joinToken?: string | null;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // The message the host is answering (host only; see post_chat_message).
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [name, setName] = useState(() => localStorage.getItem("chat_display_name") ?? "");
  const [nameConfirmed, setNameConfirmed] = useState(() => !!localStorage.getItem("chat_display_name"));
  const bottomRef = useRef<HTMLDivElement>(null);
  // Ids of real messages typed during THIS session. They skip the reaction
  // delay and appear immediately. AI chat that arrives over realtime (the host
  // re-saving it while rooms are open) is not added here: it's revealed by its
  // video offset like the rest, instead of flooding the room all at once.
  const liveIdsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return;
      setAuthUserId(data.user.id);
      const displayName =
        data.user.user_metadata?.display_name ||
        data.user.email?.split("@")[0] ||
        "Host";
      setName(displayName);
      setNameConfirmed(true);
    });
  }, []);

  // Load history + subscribe to realtime
  useEffect(() => {
    let cancelled = false;
    const videoMode = videoTime != null;
    (async () => {
      const all: Message[] = [];
      for (let from = 0; from < MAX_HISTORY; from += PAGE_SIZE) {
        let query = supabase
          .from("chat_messages")
          .select("*")
          .eq("webinar_id", webinarId);
        // Video streams load the whole replay chat (revealed by offset below);
        // non-video live streams only need messages since the session started.
        if (videoMode) query = query.order("video_offset_seconds", { ascending: true, nullsFirst: false }).order("id", { ascending: true });
        else {
          if (since) query = query.gte("created_at", since);
          query = query.order("created_at", { ascending: true });
        }
        const { data } = await query.range(from, from + PAGE_SIZE - 1);
        if (cancelled || !data) return;
        all.push(...(data as unknown as Message[]));
        if (data.length < PAGE_SIZE) break;
      }
      if (!cancelled) setMessages((prev) => [...all, ...prev.filter((p) => !all.some((a) => a.id === p.id))]);
    })();

    const channel = supabase
      .channel(`chat:${webinarId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "chat_messages", filter: `webinar_id=eq.${webinarId}` },
        (payload) => {
          const m = payload.new as Message;
          if (!m.is_ai) liveIdsRef.current.add(m.id);
          setMessages((prev) => (prev.some((p) => p.id === m.id) ? prev : [...prev, m]));
        }
      )
      // Replaced or cleared AI chat leaves open rooms too. Supabase can't filter
      // delete events by column, so this hears every delete and drops the id
      // only if this room has it.
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "chat_messages" },
        (payload) => {
          const id = (payload.old as { id?: number })?.id;
          if (id != null) setMessages((prev) => prev.filter((p) => p.id !== id));
        }
      )
      .subscribe();

    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [webinarId, since, videoTime == null]);

  // Video mode: reveal messages "reached" by the video timeline.
  // - Pre-generated AI chat is held back by its own delay (see
  //   LEGACY_REACTION_DELAY_SECONDS) so reactions trail the point being made.
  // - Live posts (arrived over realtime this session) show immediately — they're
  //   real, not scripted, so no delay.
  // Ordering is by the moment each message *reveals* (offset, plus the delay for
  // AI), not DB insert time — otherwise a live post (inserted "now") sinks below
  // AI messages that belong later in the video. Pre-show (videoTime=null, no
  // since): show nothing. Non-simulated live (since set): show all, insert order.
  const delayOf = (m: Message) => m.reaction_delay_seconds ?? LEGACY_REACTION_DELAY_SECONDS;
  const revealKey = (m: Message) => {
    const off = m.video_offset_seconds ?? 0;
    return liveIdsRef.current.has(m.id) ? off : off + delayOf(m);
  };
  // Messages the host hid from replays, and replies to them. Anyone in the
  // room when it was typed (this session's live ids) still sees it.
  const hiddenIds = new Set(messages.filter((m) => m.hidden_from_replay).map((m) => m.id));
  const hiddenFromReplay = (m: Message) =>
    !liveIdsRef.current.has(m.id) && (hiddenIds.has(m.id) || (m.reply_to_id != null && hiddenIds.has(m.reply_to_id)));
  const visibleMessages = videoTime != null
    ? messages
        .filter((m) =>
          !hiddenFromReplay(m) && (
            liveIdsRef.current.has(m.id) ||
            (m.video_offset_seconds != null && m.video_offset_seconds + delayOf(m) <= videoTime)
          )
        )
        .sort((a, b) => revealKey(a) - revealKey(b) || a.id - b.id)
    : since
    ? messages
    : [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleMessages.length]);

  function confirmName() {
    const trimmed = name.trim();
    if (!trimmed) return;
    localStorage.setItem("chat_display_name", trimmed);
    setName(trimmed);
    setNameConfirmed(true);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || !nameConfirmed || busy) return;
    setBusy(true);
    // Post via the RPC: it binds user_id server-side (no spoofing), authorizes
    // anon attendees by join token, and enforces length limits.
    const { error } = await supabase.rpc("post_chat_message" as any, {
      _webinar_id: webinarId,
      _display_name: name.slice(0, 60),
      _body: text.trim().slice(0, 500),
      _video_offset_seconds: videoTime != null ? Math.floor(videoTime) : null,
      _join_token: joinToken ?? null,
      _reply_to_id: replyTo?.id ?? null,
    });
    if (!error) { setText(""); setReplyTo(null); }
    else toast.error("Message didn't send. Please try again.");
    setBusy(false);
  }

  const card = variant === "card";
  const viewerIsHost = !!hostId && authUserId === hostId;
  const byId = new Map(messages.map((m) => [m.id, m]));
  return (
    <aside
      className={card
        ? "flex h-[45dvh] min-h-0 w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-border bg-card/60 md:h-auto md:w-80"
        : "flex w-full shrink-0 flex-col border-t border-border bg-background md:w-72 md:border-t-0 md:border-l"}
      style={card ? undefined : ({ height: "clamp(180px, 40dvh, 9999px)" } as React.CSSProperties)}
    >
      {card ? (
        <div className="px-5 pb-2 pt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Chat</div>
      ) : (
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
          <span className="text-sm font-semibold">Live Chat</span>
        </div>
      )}

      <div className={card ? "flex-1 space-y-4 overflow-y-auto px-5 py-3" : "flex-1 overflow-y-auto px-3 py-3 space-y-4"}>
        {visibleMessages.length === 0 && (
          <p className="pt-6 text-center text-xs text-muted-foreground">
            No messages yet — be the first!
          </p>
        )}
        {visibleMessages.slice(-150).map((m) => {
          const isHost = hostId && m.user_id === hostId;
          const parent = m.reply_to_id != null ? byId.get(m.reply_to_id) : undefined;
          return (
            <div key={m.id} className="group space-y-0.5">
              {parent && (
                <div className="mb-1 flex items-start gap-1.5 border-l-2 border-amber-400/50 pl-2 text-xs text-muted-foreground">
                  <CornerDownRight className="mt-0.5 h-3 w-3 shrink-0" />
                  <span className="line-clamp-2"><span className="font-medium">{parent.display_name}:</span> {parent.body}</span>
                </div>
              )}
              <div className="flex items-baseline gap-2">
                <span className={`text-xs ${card ? "font-medium" : "font-semibold"} ${isHost ? "text-amber-400" : card ? "text-muted-foreground" : "text-primary"}`}>
                  {m.display_name}
                </span>
                {isHost && (
                  <span className="rounded bg-amber-400/20 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-400">
                    Host
                  </span>
                )}
                {viewerIsHost && !isHost && (
                  <button
                    type="button"
                    onClick={() => setReplyTo(m)}
                    className="ml-auto rounded px-1.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/10"
                  >
                    Reply
                  </button>
                )}
              </div>
              <p className={`${card ? "text-[15px] font-medium" : "text-sm"} leading-snug text-foreground break-words`}>{m.body}</p>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className={card ? "space-y-2 border-t border-border/60 p-4" : "border-t border-border p-3 space-y-2"}>
        {!nameConfirmed ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Enter a display name to chat:</p>
            <div className="flex gap-2">
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && confirmName()}
                placeholder="Your name…"
                className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                onClick={confirmName}
                disabled={!name.trim()}
                className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
              >
                Join
              </button>
            </div>
          </div>
        ) : (
          <>
            {replyTo && (
              <div className="flex items-start gap-2 rounded-md bg-muted/60 px-2.5 py-1.5 text-xs">
                <CornerDownRight className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                <span className="line-clamp-2 flex-1 text-muted-foreground">
                  Replying to <span className="font-medium text-foreground">{replyTo.display_name}</span>: {replyTo.body}
                </span>
                <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <form onSubmit={send} className="flex gap-2">
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={replyTo ? `Reply to ${replyTo.display_name}…` : "Say something…"}
                disabled={busy}
                maxLength={300}
                className="flex-1 rounded-md border border-input bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
              />
              <button
                type="submit"
                disabled={busy || !text.trim()}
                className="rounded-md bg-primary p-2 text-primary-foreground disabled:opacity-50 hover:opacity-90 transition-opacity"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">
                Chatting as <span className="font-medium text-foreground">{name}</span>
              </span>
              <button
                onClick={() => { setNameConfirmed(false); localStorage.removeItem("chat_display_name"); }}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Change
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
