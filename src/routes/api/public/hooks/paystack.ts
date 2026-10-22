import { createFileRoute } from "@tanstack/react-router";
import crypto from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { notifyAdmins, naira, createAdminNotification } from "@/lib/admin-notify";
import { grantTransferPro } from "@/lib/pro-transfer.server";

type PaystackEvent = {
  event: string;
  data: {
    reference?: string;
    amount?: number;
    currency?: string;
    channel?: string;
    paid_at?: string;
    metadata?: { user_id?: string; type?: string; webinar_id?: string; quantity?: number | string; interval?: string };
    plan?: string | { plan_code?: string } | null;
    subscription_code?: string;
    email_token?: string;
    next_payment_date?: string;
    customer?: { email?: string; customer_code?: string };
    subscription?: { subscription_code?: string };
    // Present on failed charges / invoice.payment_failed — the human-readable
    // decline reason (e.g. "Insufficient funds", "Card declined").
    gateway_response?: string;
    message?: string;
    transaction?: { gateway_response?: string; message?: string };
  };
};

// Best-effort human decline reason from a failed-payment event.
function declineReason(evt: PaystackEvent): string | null {
  return (
    evt.data.transaction?.gateway_response ??
    evt.data.gateway_response ??
    evt.data.transaction?.message ??
    evt.data.message ??
    null
  );
}

async function resolveUserId(evt: PaystackEvent): Promise<string | null> {
  const metaUserId = evt.data.metadata?.user_id;
  if (metaUserId) return metaUserId;

  const customerCode = evt.data.customer?.customer_code;
  if (customerCode) {
    const { data } = await supabaseAdmin
      .from("subscriptions" as any)
      .select("user_id")
      .eq("paystack_customer_code", customerCode)
      .maybeSingle();
    const row = data as { user_id: string } | null;
    if (row?.user_id) return row.user_id;
  }

  const email = evt.data.customer?.email;
  if (email) {
    const { data } = await supabaseAdmin.rpc("get_user_id_by_email" as any, { _email: email });
    if (data) return data as string;
  }
  return null;
}

async function upsertForUser(userId: string, patch: Record<string, unknown>) {
  const { data: existing } = await supabaseAdmin
    .from("subscriptions" as any)
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (existing) {
    await supabaseAdmin.from("subscriptions" as any).update(patch).eq("user_id", userId);
  } else {
    await supabaseAdmin.from("subscriptions" as any).insert({ user_id: userId, ...patch });
  }
}

// Record revenue in our own ledger — Paystack's list API can't attribute
// transactions to this app reliably. Reference is unique, so webhook retries
// don't double-count. Returns true only when this reference was newly recorded
// (not a retry), so callers can make side effects idempotent.
async function recordTransaction(evt: PaystackEvent, userId: string): Promise<boolean> {
  if (!evt.data.reference || typeof evt.data.amount !== "number") return false;
  const { data } = await supabaseAdmin
    .from("billing_transactions" as any)
    .upsert(
      {
        reference: evt.data.reference,
        user_id: userId,
        customer_email: evt.data.customer?.email ?? null,
        amount_kobo: evt.data.amount,
        currency: evt.data.currency ?? "NGN",
        channel: evt.data.channel ?? null,
        paid_at: evt.data.paid_at ?? new Date().toISOString(),
      },
      { onConflict: "reference", ignoreDuplicates: true },
    )
    .select("reference");
  // ignoreDuplicates returns the inserted rows; empty array means it was a retry.
  return Array.isArray(data) && data.length > 0;
}

async function routeEvent(evt: PaystackEvent) {
  const userId = await resolveUserId(evt);
  if (!userId) return; // nothing we can attribute this to — drop it

  switch (evt.event) {
    case "charge.success": {
      // One-time simulated-viewer purchase (no subscription plan).
      if (evt.data.metadata?.type === "viewer_boost") {
        const webinarId = evt.data.metadata.webinar_id;
        const qty = Number(evt.data.metadata.quantity);
        if (webinarId && Number.isFinite(qty) && qty > 0) {
          // Record first; only increment the pool when this is a NEW reference,
          // so Paystack webhook retries don't grant the viewers twice.
          const isNew = await recordTransaction(evt, userId);
          if (isNew) {
            await supabaseAdmin.rpc("add_simulated_viewers" as any, { _webinar_id: webinarId, _qty: Math.floor(qty) });
            await notifyAdmins(
              `💰 Convo: viewer boost — ${naira(evt.data.amount)}`,
              `<p><b>${evt.data.customer?.email ?? "A host"}</b> bought <b>${Math.floor(qty)}</b> simulated viewers for <b>${naira(evt.data.amount)}</b>.</p>
               <p>Webinar: ${webinarId}<br/>Reference: ${evt.data.reference}</p>`,
            );
            await createAdminNotification({
              type: "payment", emailed: true,
              title: `Viewer boost — ${naira(evt.data.amount)}`,
              body: `${evt.data.customer?.email ?? "A host"} bought ${Math.floor(qty)} simulated viewers.`,
              metadata: { webinar_id: webinarId, reference: evt.data.reference },
            });
            await createAdminNotification({
              userId, type: "payment", emailed: true,
              title: `Payment successful — ${naira(evt.data.amount)}`,
              body: `Your purchase of ${Math.floor(qty)} simulated viewers was successful. They run for 30 days.`,
              metadata: { webinar_id: webinarId, reference: evt.data.reference },
            });
          }
        }
        return;
      }
      // Pro paid by transfer (one-off, no plan): grant a fixed period.
      if (evt.data.metadata?.type === "pro_transfer") {
        if (!evt.data.reference || typeof evt.data.amount !== "number") return;
        await grantTransferPro({
          userId,
          reference: evt.data.reference,
          amountKobo: evt.data.amount,
          currency: evt.data.currency,
          channel: evt.data.channel,
          paidAt: evt.data.paid_at,
          email: evt.data.customer?.email,
          customerCode: evt.data.customer?.customer_code,
          interval: evt.data.metadata.interval === "annual" ? "annual" : "monthly",
        });
        return;
      }
      // Otherwise only relevant if this charge is tied to a subscription plan.
      if (!evt.data.plan) return;
      await upsertForUser(userId, {
        status: "active",
        paystack_customer_code: evt.data.customer?.customer_code ?? null,
        last_transaction_reference: evt.data.reference ?? null,
        last_failure_reason: null, // a successful charge clears any prior failure
        payment_method: "card",
      });
      const subIsNew = await recordTransaction(evt, userId);
      if (subIsNew) {
        await notifyAdmins(
          `💳 Convo: Pro payment — ${naira(evt.data.amount)}`,
          `<p><b>${evt.data.customer?.email ?? "A user"}</b> paid <b>${naira(evt.data.amount)}</b> for Convo Pro.</p>
           <p>Reference: ${evt.data.reference}</p>`,
        );
        await createAdminNotification({
          type: "payment", emailed: true,
          title: `Pro payment — ${naira(evt.data.amount)}`,
          body: `${evt.data.customer?.email ?? "A user"} subscribed to Convo Pro.`,
          metadata: { reference: evt.data.reference },
        });
        await createAdminNotification({
          userId, type: "payment", emailed: true,
          title: "You're on Pro 🎉",
          body: `Your Convo Pro payment of ${naira(evt.data.amount)} was successful.`,
          metadata: { reference: evt.data.reference },
        });
      }
      // Referral only counts once the referred user becomes Pro.
      await supabaseAdmin.rpc("qualify_referral" as any, { _referred: userId });
      return;
    }
    case "subscription.create": {
      const planCode = typeof evt.data.plan === "string" ? evt.data.plan : evt.data.plan?.plan_code ?? null;
      await upsertForUser(userId, {
        status: "active",
        paystack_customer_code: evt.data.customer?.customer_code ?? null,
        paystack_subscription_code: evt.data.subscription_code ?? null,
        paystack_email_token: evt.data.email_token ?? null,
        paystack_plan_code: planCode,
        current_period_end: evt.data.next_payment_date ?? null,
        cancel_at_period_end: false,
        payment_method: "card",
        renewal_reminder_sent_at: null,
      });
      return;
    }
    case "invoice.payment_failed": {
      await upsertForUser(userId, {
        status: "attention",
        last_failure_reason: declineReason(evt),
        last_failure_at: new Date().toISOString(),
      });
      return;
    }
    case "subscription.disable":
    case "subscription.not_renew": {
      await upsertForUser(userId, { status: "non_renewing", cancel_at_period_end: true });
      return;
    }
    default:
      return;
  }
}

async function handlePaystackWebhook(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) return new Response("Not configured", { status: 500 });

  const expected = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  if (!signature || signature !== expected) {
    console.warn(`[webhook-fail] paystack: invalid signature from ${request.headers.get("x-forwarded-for") ?? "unknown"}`);
    return new Response("Invalid signature", { status: 401 });
  }

  let event: PaystackEvent;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("Bad payload", { status: 400 });
  }

  try {
    await routeEvent(event);
  } catch (err) {
    console.error("[paystack webhook]", err);
  }
  // Always 200 once the signature is verified — Paystack retries on non-2xx,
  // and a processing error on our side shouldn't trigger a retry storm.
  return new Response("OK", { status: 200 });
}

export const Route = createFileRoute("/api/public/hooks/paystack")({
  server: {
    handlers: {
      POST: ({ request }) => handlePaystackWebhook(request),
    },
  },
});
