import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

async function getVerifiedUser(accessToken: string) {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const email = claims.claims.email as string | undefined;
  if (!email) throw new Error("No email on account");
  return { userId: claims.claims.sub as string, email };
}

function paystackHeaders() {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) throw new Error("Paystack is not configured");
  return { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };
}

export const initializeSubscriptionCheckout = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), callbackUrl: z.string().url() }).parse)
  .handler(async ({ data }) => {
    const { userId, email } = await getVerifiedUser(data.accessToken);
    const planCode = process.env.PAYSTACK_PLAN_CODE;
    if (!planCode) throw new Error("Paystack plan is not configured");

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify({
        email,
        amount: 500000, // ₦5,000 in kobo (must match the Paystack plan amount)
        plan: planCode,
        currency: "NGN",
        callback_url: data.callbackUrl,
        metadata: { user_id: userId },
      }),
    });
    const json = (await res.json()) as { status: boolean; message?: string; data?: { authorization_url: string; reference: string } };
    if (!json.status || !json.data) throw new Error(json.message || "Could not start checkout");
    return { authorizationUrl: json.data.authorization_url, reference: json.data.reference };
  });

// One-time purchase of simulated viewers for a webinar (₦1000 per 100).
// Not a subscription — no plan on the transaction, so the webhook treats it
// as a one-off charge (see paystack.ts, viewer_boost branch).
export const initializeViewerBoostCheckout = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      accessToken: z.string().min(1),
      webinarId: z.string().uuid(),
      quantity: z.number().int().positive().max(100000).refine((q) => q % 100 === 0, {
        message: "Quantity must be a multiple of 100",
      }),
      callbackUrl: z.string().url(),
    }).parse,
  )
  .handler(async ({ data }) => {
    const { userId, email } = await getVerifiedUser(data.accessToken);

    // Must own the webinar being boosted.
    const { data: w } = await supabaseAdmin
      .from("webinars")
      .select("id,host_id")
      .eq("id", data.webinarId)
      .single();
    if (!w) throw new Error("Webinar not found");
    if (w.host_id !== userId) throw new Error("Not the host");

    const amountKobo = data.quantity * 1000; // ₦10 per viewer → ₦1000 per 100

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify({
        email,
        amount: amountKobo,
        currency: "NGN",
        callback_url: data.callbackUrl,
        metadata: { type: "viewer_boost", user_id: userId, webinar_id: data.webinarId, quantity: data.quantity },
      }),
    });
    const json = (await res.json()) as { status: boolean; message?: string; data?: { authorization_url: string; reference: string } };
    if (!json.status || !json.data) throw new Error(json.message || "Could not start checkout");
    return { authorizationUrl: json.data.authorization_url, reference: json.data.reference };
  });

export const getSubscriptionManageLink = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    const { userId } = await getVerifiedUser(data.accessToken);
    const { data: sub } = await supabaseAdmin
      .from("subscriptions" as any)
      .select("paystack_subscription_code,paystack_email_token")
      .eq("user_id", userId)
      .maybeSingle();
    const row = sub as { paystack_subscription_code: string | null; paystack_email_token: string | null } | null;
    if (!row?.paystack_subscription_code || !row.paystack_email_token) {
      throw new Error("No active subscription to manage");
    }

    const res = await fetch(
      `https://api.paystack.co/subscription/${row.paystack_subscription_code}/manage/link`,
      { headers: paystackHeaders() },
    );
    const json = (await res.json()) as { status: boolean; message?: string; data?: { link: string } };
    if (!json.status || !json.data) throw new Error(json.message || "Could not get manage link");
    return { link: json.data.link };
  });
