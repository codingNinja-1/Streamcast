import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

async function assertHostAndPlan(webinarId: string, accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub;

  const { data: w } = await supabaseAdmin
    .from("webinars")
    .select("id,host_id")
    .eq("id", webinarId)
    .single();
  if (!w) throw new Error("Webinar not found");
  if (w.host_id !== userId) throw new Error("Not the host");

  const { data: plan } = await supabaseAdmin.rpc("get_user_plan" as any, { _user_id: userId });
  if (plan !== "pro") throw new Error("AI replay chat is a Pro feature. Upgrade to unlock it.");

  return w;
}

async function requireUser(accessToken: string): Promise<string> {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  return claims.claims.sub as string;
}

// ~20 MB of base64 ≈ 15 MB decoded — caps the work pdf-parse/mammoth will do.
const MAX_SCRIPT_BASE64_LEN = 20 * 1024 * 1024;

export const extractScriptText = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({
      accessToken: z.string().min(1),
      base64: z.string().max(MAX_SCRIPT_BASE64_LEN, "File is too large (max ~15 MB)"),
      mimeType: z.string().max(200),
      filename: z.string().max(300),
    }).parse(data)
  )
  .handler(async ({ data }) => {
    await requireUser(data.accessToken);
    const buf = Buffer.from(data.base64, "base64");
    const ext = data.filename.split(".").pop()?.toLowerCase() ?? "";
    const mime = data.mimeType.toLowerCase();

    if (mime.includes("pdf") || ext === "pdf") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfModule = await import("pdf-parse") as any;
      const pdfParse = pdfModule.default ?? pdfModule;
      const result = await pdfParse(buf);
      return result.text as string;
    }

    if (mime.includes("wordprocessingml") || mime.includes("msword") || ext === "docx" || ext === "doc") {
      const mammoth = await import("mammoth");
      const result = await mammoth.extractRawText({ buffer: buf });
      return result.value;
    }

    return buf.toString("utf-8");
  });

export type GeneratedMessage = {
  display_name: string;
  body: string;
  video_offset_seconds: number;
};

const TranscriptCueSchema = z.object({ start: z.number(), end: z.number(), text: z.string() });

// ~1 message every 6s, leaving a 30s buffer at the start and end. A believable
// "busy" chat — 1/3s (a message every few seconds for an hour) was both
// unrealistic and, on Groq's free tier, far too many tokens to generate quickly.
const TARGET_INTERVAL_SECONDS = 6;
const EDGE_BUFFER_SECONDS = 30;
// One AI call per chunk. Larger chunks = fewer total requests (Groq's free tier
// caps requests/min), while ~50 messages/chunk still fits the model's reliable
// output and the token budget.
const CHUNK_SECONDS = 300;
const USED_NAMES_WINDOW = 6;
// The browser drives generation one batch of chunks per request so no single
// serverless call runs long enough to hit Vercel's function timeout. Each call
// stops before this deadline; the client then requests the next batch.
const CALL_BUDGET_MS = 45_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Calls Groq, retrying on 429 (respecting Retry-After) but never past `deadline`
// so a rate-limited chunk can't blow the serverless timeout. Returns null if it
// couldn't complete in time — the client will retry that chunk in a later batch.
async function groqChat(prompt: string, deadline: number): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() >= deadline) return null;
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2 ** attempt) * 1000;
      if (Date.now() + waitMs >= deadline) return null; // won't finish in time — defer to next batch
      await sleep(waitMs + Math.floor((attempt * 137) % 500));
      continue;
    }
    if (!res.ok) return null;

    const json = (await res.json()) as { choices?: { message: { content: string } }[] };
    return json.choices?.[0]?.message?.content ?? null;
  }
}

function formatTranscriptSlice(cues: { start: number; end: number; text: string }[], from: number, to: number): string {
  return cues
    .filter((c) => c.start >= from - 10 && c.start < to + 10)
    .map((c) => `[${Math.floor(c.start / 60)}:${String(Math.floor(c.start % 60)).padStart(2, "0")}] ${c.text}`)
    .join("\n");
}

function sliceScriptByProportion(script: string, from: number, to: number, totalDuration: number): string {
  const len = script.length;
  const start = Math.floor((from / totalDuration) * len);
  const end = Math.ceil((to / totalDuration) * len);
  return script.slice(Math.max(0, start - 80), Math.min(len, end + 80));
}

async function generateChunk(opts: {
  webinarTitle: string;
  chunkFrom: number;
  chunkTo: number;
  contentBlock: string;
  hasTranscript: boolean;
  targetCount: number;
  recentNames: string[];
  country: string | null;
  deadline: number;
}): Promise<{ messages: GeneratedMessage[]; ok: boolean }> {
  if (opts.targetCount <= 0 || !opts.contentBlock.trim()) return { messages: [], ok: true };

  const hasCountry = !!opts.country && opts.country !== "International mix";
  const nameRule = hasCountry
    ? `Use authentic first names that are common and realistic for people from ${opts.country}. Draw naturally from that country's real naming traditions across its major ethnic and regional groups. Do NOT default to generic American/Western names (Emily, Liam, Ava, Noah, Sophia, Sarah) unless those names are genuinely common in ${opts.country}.`
    : `Use a diverse international mix of realistic first names from around the world — not predominantly American/Western.`;
  const toneRule = hasCountry
    ? `Mix types: quick reactions, questions, "taking notes 📝", agreement, brief personal comments. A little local conversational flavour appropriate to ${opts.country} is fine, but keep most messages clear and standard.`
    : `Mix types: quick reactions, questions, "taking notes 📝", agreement, brief personal comments.`;

  const prompt = `You are generating realistic audience chat messages for a webinar replay system.

Webinar title: "${opts.webinarTitle}"
This is one segment of a longer video, covering ${opts.chunkFrom}s to ${opts.chunkTo}s.

${opts.hasTranscript ? "Transcript for this segment (real timestamps — anchor messages to what's actually being said at that moment):" : "Script excerpt for this segment:"}
---
${opts.contentBlock}
---

Generate EXACTLY ${opts.targetCount} chat messages real attendees would send during THIS segment (between ${opts.chunkFrom}s and ${opts.chunkTo}s only).

DISTRIBUTION RULES:
- Spread messages roughly evenly across the ${opts.chunkFrom}-${opts.chunkTo}s window — average ~${TARGET_INTERVAL_SECONDS}s apart, this should feel like a constantly rolling live chat, never silent for more than ~8 seconds
- It's fine to cluster 2-3 messages within a couple seconds when something reaction-worthy happens, as long as the overall average gap stays small
- Minimum 1 second between any two messages

CONTENT RULES:
1. Tightly correlate each message's content and timing to what's being said at that exact moment in the segment above — react to the specific point being made, not generic filler
2. ${nameRule} Avoid reusing: ${opts.recentNames.join(", ") || "(none yet)"}
3. ${toneRule}
4. Keep messages 2-15 words, casual tone
5. video_offset_seconds must be an integer between ${opts.chunkFrom} and ${opts.chunkTo}

Respond with ONLY a valid JSON array, no markdown, no explanation:
[
  { "display_name": "Alex", "body": "this is exactly what I needed", "video_offset_seconds": ${opts.chunkFrom + 5} },
  ...
]`;

  const content = await groqChat(prompt, opts.deadline);
  if (content == null) return { messages: [], ok: false }; // rate-limited / ran out of time

  try {
    const raw = content.trim();
    const jsonStr = raw.startsWith("[") ? raw : raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1);
    const messages: GeneratedMessage[] = JSON.parse(jsonStr);
    const cleaned = messages
      .filter((m) => m.display_name && m.body && typeof m.video_offset_seconds === "number")
      .map((m) => ({ ...m, video_offset_seconds: Math.floor(m.video_offset_seconds) }))
      .filter((m) => m.video_offset_seconds >= opts.chunkFrom && m.video_offset_seconds <= opts.chunkTo);
    return { messages: cleaned, ok: true };
  } catch {
    return { messages: [], ok: false }; // unparseable response
  }
}

// Generates ONE batch of chunks (starting at fromChunk) and returns a cursor to
// the next unprocessed chunk. The browser calls this repeatedly, showing a
// progress bar, so no single request runs long enough to hit the Vercel timeout
// and Groq's rate limit is paced across many short requests. Ordering + the
// global 1s-gap dedup happen client-side once all batches are collected.
export const generateAiChat = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({
      webinarId: z.string().uuid(),
      accessToken: z.string().min(1),
      script: z.string().optional(),
      transcriptCues: z.array(TranscriptCueSchema).optional(),
      durationMinutes: z.number().min(1).max(240),
      webinarTitle: z.string(),
      country: z.string().max(60).optional(),
      fromChunk: z.number().int().min(0).optional(),
      recentNames: z.array(z.string()).max(USED_NAMES_WINDOW).optional(),
    }).refine((d) => !!d.script?.trim() || !!d.transcriptCues?.length, {
      message: "Either a script or a transcript is required",
    }).parse(data)
  )
  .handler(async ({ data }) => {
    await assertHostAndPlan(data.webinarId, data.accessToken);

    const durationSeconds = data.durationMinutes * 60;
    const from = EDGE_BUFFER_SECONDS;
    const to = durationSeconds - EDGE_BUFFER_SECONDS;
    if (to <= from) return { messages: [], nextChunk: null, totalChunks: 0, recentNames: [] };

    const hasTranscript = !!data.transcriptCues?.length;

    const chunks: { from: number; to: number }[] = [];
    for (let c = from; c < to; c += CHUNK_SECONDS) {
      chunks.push({ from: c, to: Math.min(to, c + CHUNK_SECONDS) });
    }

    const deadline = Date.now() + CALL_BUDGET_MS;
    const recentNames: string[] = [...(data.recentNames ?? [])];
    const messages: GeneratedMessage[] = [];
    let i = data.fromChunk ?? 0;

    // Process chunks sequentially until the call budget is spent or a chunk
    // can't finish in time — leaving the cursor on the first unfinished chunk.
    for (; i < chunks.length; i++) {
      if (Date.now() >= deadline) break;
      const chunk = chunks[i];
      const contentBlock = hasTranscript
        ? formatTranscriptSlice(data.transcriptCues!, chunk.from, chunk.to)
        : sliceScriptByProportion(data.script!, chunk.from, chunk.to, durationSeconds);
      const targetCount = Math.max(1, Math.round((chunk.to - chunk.from) / TARGET_INTERVAL_SECONDS));
      const r = await generateChunk({
        webinarTitle: data.webinarTitle,
        chunkFrom: chunk.from,
        chunkTo: chunk.to,
        contentBlock,
        hasTranscript,
        targetCount,
        recentNames: recentNames.slice(-USED_NAMES_WINDOW),
        country: data.country ?? null,
        deadline,
      });
      if (!r.ok) break; // ran out of time / rate-limited — client retries from i
      messages.push(...r.messages);
      recentNames.push(...r.messages.map((m) => m.display_name));
    }

    const nextChunk = i < chunks.length ? i : null;
    return {
      messages,
      nextChunk,
      totalChunks: chunks.length,
      recentNames: recentNames.slice(-USED_NAMES_WINDOW),
    };
  });
