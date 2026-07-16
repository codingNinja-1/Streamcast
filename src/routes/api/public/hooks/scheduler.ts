import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

// Generates upcoming occurrences for active automated webinars and
// auto-starts/auto-ends them on schedule. Called on a fixed interval —
// see src/server.ts's scheduled() (Cloudflare) or the /tick hook (Node hosts).
export async function runScheduler() {
  const supabase = supabaseAdmin;

  // 1. For each automated, non-draft webinar, generate occurrences.
  const { data: webinars, error: wErr } = await supabase
    .from("webinars")
    .select("id")
    .eq("is_automated", true)
    .neq("status", "draft");
  if (wErr) {
    return { error: wErr.message };
  }
  for (const w of webinars ?? []) {
    await supabase.rpc("generate_webinar_occurrences", { _webinar_id: w.id });
  }

  // 2. Start due occurrences (also seeds live_now + follow_up email jobs).
  const { data: started } = await supabase.rpc("start_due_occurrences");
  // 3. End finished occurrences.
  const { data: ended } = await supabase.rpc("end_finished_occurrences");

  return {
    ok: true,
    generated_for: webinars?.length ?? 0,
    started: started ?? [],
    ended: ended ?? 0,
  };
}

export const Route = createFileRoute("/api/public/hooks/scheduler")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (request.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
          console.warn(`[auth-fail] scheduler: bad cron secret from ${request.headers.get("x-forwarded-for") ?? "unknown"}`);
          return new Response("Unauthorized", { status: 401 });
        }
        const result = await runScheduler();
        if ("error" in result) {
          console.error("[scheduler] run failed:", (result as { error: string }).error);
          return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
        }
        return Response.json(result);
      },
    },
  },
});
