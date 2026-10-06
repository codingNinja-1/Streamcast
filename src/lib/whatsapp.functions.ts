import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendWhatsAppTemplate, sendWhatsAppText, termiiStatus } from "@/lib/termii.server";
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

async function myNumber(userId: string) {
  const { data } = await supabaseAdmin.from("host_contacts" as any).select("whatsapp").eq("user_id", userId).maybeSingle();
  return (data as { whatsapp?: string } | null)?.whatsapp ?? null;
}

// Which Termii settings are present (never their values), and the admin's own
// number, which test messages go to.
export const getWhatsAppSetup = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    return { status: termiiStatus(), myNumber: await myNumber(userId) };
  });

// Sends a test to the admin's own WhatsApp: an approved template (values fill
// {{1}}, {{2}}, … in order), or free-form text, which only arrives within 24
// hours of the admin messaging the business number.
export const sendWhatsAppTest = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      accessToken: z.string().min(1),
      templateId: z.string().trim().max(200).optional(),
      values: z.array(z.string().max(500)).max(10).optional(),
      text: z.string().trim().max(1000).optional(),
    }).parse,
  )
  .handler(async ({ data }) => {
    const userId = await assertAdmin(data.accessToken);
    const to = await myNumber(userId);
    if (!to) throw new Error("Add your own WhatsApp number first (you'll be asked for it in the dashboard).");
    const result = data.templateId
      ? await sendWhatsAppTemplate({ to, templateId: data.templateId, data: Object.fromEntries((data.values ?? []).map((v, i) => [String(i + 1), v])) })
      : data.text
        ? await sendWhatsAppText({ to, text: data.text })
        : { ok: false as const, error: "Enter a template ID or a message." };
    if (!result.ok) throw new Error(result.error);
    return { to };
  });
