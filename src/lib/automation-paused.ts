import { supabase } from "@/integrations/supabase/client";

// Whether an automated webinar is paused because its host's Pro ended
// (20261101120000). Registration pages then show no upcoming sessions.
// False if the check fails, e.g. before that migration is applied.
export async function isAutomationPaused(webinarId: string) {
  const { data } = await supabase.from("webinars").select("automation_paused_at" as any).eq("id", webinarId).maybeSingle();
  return !!(data as { automation_paused_at?: string | null } | null)?.automation_paused_at;
}
