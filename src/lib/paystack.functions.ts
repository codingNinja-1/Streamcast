import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { notifyAdmins, naira } from "@/lib/admin-notify";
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
  .inputValidator(z.object({ accessToken: z.string().min(1), callbackUrl: z.string().url(), interval: z.enum(["monthly", "annual"]).optional() }).parse)
  .handler(async ({ data }) => {
    const { userId, email } = await getVerifiedUser(data.accessToken);
    const annual = data.interval === "annual";
    const planCode = annual ? process.env.PAYSTACK_PLAN_CODE_ANNUAL : process.env.PAYSTACK_PLAN_CODE;
    if (!planCode) throw new Error(annual ? "The annual plan isn't set up yet — please use monthly for now." : "Paystack plan is not configured");

    // Amount comes from the admin-editable app_config (falls back to ₦5,000).
    // Annual = 10× the monthly price (pay for 10 months, get 12 → 2 months free).
    // NOTE: the Paystack PLAN's own amount governs recurring charges, so when the
    // price is changed here the matching Paystack plan must be updated too.
    const { data: cfg } = await supabaseAdmin
      .from("app_config" as any).select("pro_price_naira").eq("id", true).maybeSingle();
    const priceNaira = (cfg as { pro_price_naira?: number } | null)?.pro_price_naira ?? 5000;
    const amountNaira = annual ? priceNaira * 10 : priceNaira;

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify({
        email,
        amount: amountNaira * 100, // kobo (should match the Paystack plan amount)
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

// Pro paid by transfer: a one-off charge with NO plan, so Paystack offers every
// channel (bank transfer, USSD, card). Grants a fixed period with no auto-debit;
// see pro-transfer.server.ts for the grant, reminders and expiry.
export const initializeTransferCheckout = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), callbackUrl: z.string().url(), interval: z.enum(["monthly", "annual"]) }).parse)
  .handler(async ({ data }) => {
    const { userId, email } = await getVerifiedUser(data.accessToken);
    const { getSubscriptionRow, hasAutoRenewingCard } = await import("@/lib/pro-transfer.server");
    if (hasAutoRenewingCard(await getSubscriptionRow(userId))) {
      throw new Error("Your Pro already renews by card. Cancel it from Manage subscription first if you'd rather pay by transfer.");
    }

    const { data: cfg } = await supabaseAdmin
      .from("app_config" as any).select("pro_price_naira").eq("id", true).maybeSingle();
    const priceNaira = (cfg as { pro_price_naira?: number } | null)?.pro_price_naira ?? 5000;
    const amountNaira = data.interval === "annual" ? priceNaira * 10 : priceNaira;

    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify({
        email,
        amount: amountNaira * 100,
        currency: "NGN",
        callback_url: data.callbackUrl,
        metadata: { type: "pro_transfer", user_id: userId, interval: data.interval },
      }),
    });
    const json = (await res.json()) as { status: boolean; message?: string; data?: { authorization_url: string; reference: string } };
    if (!json.status || !json.data) throw new Error(json.message || "Could not start checkout");
    return { authorizationUrl: json.data.authorization_url, reference: json.data.reference };
  });

// Confirm a transfer payment on return from Paystack and grant Pro straight
// away, without waiting for the webhook. Idempotent with the webhook.
export const verifyProTransfer = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), reference: z.string().min(1).max(200) }).parse)
  .handler(async ({ data }): Promise<{ active: boolean; periodEnd: string | null; pending?: boolean }> => {
    const { userId } = await getVerifiedUser(data.accessToken);
    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(data.reference)}`,
      { headers: paystackHeaders() },
    );
    const json = (await res.json()) as {
      status: boolean;
      data?: {
        status: string; reference: string; amount: number; currency?: string; channel?: string; paid_at?: string;
        customer?: { email?: string; customer_code?: string };
        metadata?: { type?: string; user_id?: string; interval?: string };
      };
    };
    const tx = json.data;
    // Transfers can take a few minutes to confirm; the webhook grants Pro then.
    if (!json.status || !tx) return { active: false, periodEnd: null };
    if (tx.status !== "success") return { active: false, periodEnd: null, pending: tx.status === "pending" || tx.status === "ongoing" };
    const md = tx.metadata ?? {};
    if (md.type !== "pro_transfer" || md.user_id !== userId) return { active: false, periodEnd: null };

    const { grantTransferPro } = await import("@/lib/pro-transfer.server");
    const { periodEnd } = await grantTransferPro({
      userId,
      reference: tx.reference,
      amountKobo: tx.amount,
      currency: tx.currency,
      channel: tx.channel,
      paidAt: tx.paid_at,
      email: tx.customer?.email,
      customerCode: tx.customer?.customer_code,
      interval: md.interval === "annual" ? "annual" : "monthly",
    });
    return { active: true, periodEnd };
  });

// Purchase of simulated viewers for a webinar: ₦1000 per 100, running 30 days
// (each purchase is a viewer_boosts row; see viewer-boosts.server.ts).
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

// Verify a viewer-boost payment on return from Paystack and credit the viewers.
// This does NOT rely on the webhook (which may be misconfigured or delayed): it
// asks Paystack directly whether the reference was paid, then grants the pool.
// Idempotent — the billing_transactions upsert on `reference` is the guard, so
// this and the webhook can both run and viewers are only ever added once.
export const verifyViewerBoost = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1), reference: z.string().min(1).max(200) }).parse)
  .handler(async ({ data }): Promise<{ credited: boolean; quantity?: number }> => {
    const { userId } = await getVerifiedUser(data.accessToken);

    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(data.reference)}`,
      { headers: paystackHeaders() },
    );
    const json = (await res.json()) as {
      status: boolean;
      data?: {
        status: string; reference: string; amount: number; currency?: string; channel?: string;
        paid_at?: string; customer?: { email?: string };
        metadata?: { type?: string; user_id?: string; webinar_id?: string; quantity?: number | string };
      };
    };
    const tx = json.data;
    if (!json.status || !tx || tx.status !== "success") return { credited: false };

    const md = tx.metadata ?? {};
    if (md.type !== "viewer_boost") return { credited: false };
    if (md.user_id && md.user_id !== userId) return { credited: false }; // not this user's payment
    const webinarId = md.webinar_id;
    const qty = Math.floor(Number(md.quantity));
    if (!webinarId || !(qty > 0)) return { credited: false };

    // Confirm the payer owns the webinar being credited.
    const { data: w } = await supabaseAdmin
      .from("webinars").select("id,host_id").eq("id", webinarId).single();
    if (!w || w.host_id !== userId) return { credited: false };

    // Idempotent record; only grant viewers when this reference is brand new.
    const { data: inserted } = await supabaseAdmin
      .from("billing_transactions" as any)
      .upsert(
        {
          reference: tx.reference,
          user_id: userId,
          customer_email: tx.customer?.email ?? null,
          amount_kobo: tx.amount,
          currency: tx.currency ?? "NGN",
          channel: tx.channel ?? null,
          paid_at: tx.paid_at ?? new Date().toISOString(),
        },
        { onConflict: "reference", ignoreDuplicates: true },
      )
      .select("reference");
    const isNew = Array.isArray(inserted) && inserted.length > 0;
    if (isNew) {
      await supabaseAdmin.rpc("add_simulated_viewers" as any, { _webinar_id: webinarId, _qty: qty });
      await notifyAdmins(
        `💰 Convo: viewer boost — ${naira(tx.amount)}`,
        `<p><b>${tx.customer?.email ?? "A host"}</b> bought <b>${qty}</b> simulated viewers for <b>${naira(tx.amount)}</b>.</p>
         <p>Webinar: ${webinarId}<br/>Reference: ${tx.reference}</p>`,
      );
    }
    return { credited: true, quantity: qty };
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
