import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createAdminNotification } from "@/lib/admin-notify";
import type { Database } from "@/integrations/supabase/types";

// Admin moderation of any host's webinar. Row-level security only lets a
// webinar's own host update or delete it, so these run with the service role
// after verifying the caller is an admin.

async function assertAdmin(accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub as string;
  const { data: isAdmin } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!isAdmin) throw new Error("Not authorized");
  return userId;
}

const input = z.object({ accessToken: z.string().min(1), webinarId: z.string().uuid() });

async function loadWebinar(webinarId: string) {
  const { data } = await supabaseAdmin
    .from("webinars")
    .select("id,title,host_id,status,is_automated")
    .eq("id", webinarId)
    .maybeSingle();
  if (!data) throw new Error("Webinar not found");
  return data as { id: string; title: string; host_id: string; status: string; is_automated: boolean | null };
}

// Ends whatever is live right now: every live automated showing, and a live
// one-off session. Automated webinars go back to "scheduled" so their next
// showings still run; a one-off live webinar is marked ended.
export const adminEndWebinarSession = createServerFn({ method: "POST" })
  .inputValidator(input.parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);
    const w = await loadWebinar(data.webinarId);

    const { data: endedOcc } = await supabaseAdmin
      .from("webinar_occurrences")
      .update({ status: "ended" } as any)
      .eq("webinar_id", w.id)
      .eq("status", "live")
      .select("id");
    const endedShowings = Array.isArray(endedOcc) ? endedOcc.length : 0;

    let endedWebinar = false;
    if (w.status === "live") {
      const patch = w.is_automated
        ? { status: "scheduled", pay_button_enabled: false }
        : { status: "ended", live_started_at: null, pay_button_enabled: false };
      const { error } = await supabaseAdmin.from("webinars").update(patch as any).eq("id", w.id);
      if (error) throw new Error(error.message);
      endedWebinar = true;
    }

    if (!endedShowings && !endedWebinar) throw new Error("Nothing is live on this webinar right now.");
    return { endedShowings, endedWebinar };
  });

export const adminDeleteWebinar = createServerFn({ method: "POST" })
  .inputValidator(input.parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);
    const w = await loadWebinar(data.webinarId);

    // Handout files live in storage, outside the cascade.
    const { data: handouts } = await supabaseAdmin
      .from("webinar_handouts" as any)
      .select("file_path")
      .eq("webinar_id", w.id);
    const paths = ((handouts ?? []) as unknown as { file_path: string }[]).map((h) => h.file_path);
    if (paths.length) await supabaseAdmin.storage.from("handouts").remove(paths);

    const { error } = await supabaseAdmin.from("webinars").delete().eq("id", w.id);
    if (error) throw new Error(error.message);

    await createAdminNotification({
      userId: w.host_id, type: "webinar", emailed: true,
      title: "A webinar was removed",
      body: `Your webinar "${w.title}" was removed by the Convo team. Reply to any Convo email if you have questions.`,
    });
    return { deleted: true };
  });
