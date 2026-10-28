import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { nurtureFromAddress, sendNurtureTests } from "@/lib/nurture.server";
import type { Database } from "@/integrations/supabase/types";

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

// Sends the follow-up emails (or one of them) to the calling admin, or to an
// address they give, so they can be checked in a real inbox.
export const sendNurtureTestEmails = createServerFn({ method: "POST" })
  .inputValidator(z.object({
    accessToken: z.string().min(1),
    step: z.number().int().positive().optional(),
    to: z.string().trim().email().max(254).optional(), // another inbox to test with; defaults to the admin's own
  }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const { data: res } = await supabaseAdmin.auth.admin.getUserById(userId);
    const email = data.to ?? res.user?.email;
    if (!email) throw new Error("Your account has no email address.");
    const meta = res.user?.user_metadata as Record<string, string> | undefined;
    const firstName = (meta?.full_name ?? meta?.display_name ?? meta?.name ?? "").trim().split(/\s+/)[0] || null;
    const url = new URL(getRequest().url);
    const origin = process.env.PUBLIC_ORIGIN ?? `${url.protocol}//${url.host}`;
    const results = await sendNurtureTests({ to: email, userId, firstName, origin, step: data.step });
    const failed = results.filter((r) => !r.ok);
    if (failed.length) throw new Error(failed[0].error ?? "Some test emails failed to send.");
    return { sent: results.length, to: email, from: await nurtureFromAddress() };
  });
