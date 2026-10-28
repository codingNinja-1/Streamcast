import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { notifyAdmins, naira, createAdminNotification } from "@/lib/admin-notify";
import { sendSmtpMail } from "@/lib/smtp";
import { renderTemplateEmail } from "@/lib/email-template";

// Pay-by-transfer Pro. A one-off Paystack payment (no plan, so every channel
// shows: bank transfer, USSD, card) that grants Pro for a fixed period. There
// is no auto-renewal: the tick job reminds the host before the period ends
// and marks the row expired afterwards (get_user_plan already stops treating
// it as Pro once current_period_end passes).

export type ProInterval = "monthly" | "annual";
export const PERIOD_DAYS: Record<ProInterval, number> = { monthly: 30, annual: 365 };
const REMIND_DAYS_BEFORE = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

type SubRow = {
  status: string;
  payment_method: string | null;
  current_period_end: string | null;
  paystack_subscription_code: string | null;
  paystack_email_token: string | null;
};

// True while a card subscription is auto-renewing. Paying by transfer on top of
// it would charge the host twice for the same period, so checkout refuses it.
export function hasAutoRenewingCard(sub: SubRow | null) {
  if (!sub || sub.payment_method === "transfer") return false;
  if (!sub.paystack_subscription_code || sub.status !== "active") return false;
  return !sub.current_period_end || new Date(sub.current_period_end).getTime() > Date.now();
}

export async function getSubscriptionRow(userId: string): Promise<SubRow | null> {
  const { data } = await supabaseAdmin
    .from("subscriptions" as any)
    .select("status,payment_method,current_period_end,paystack_subscription_code,paystack_email_token")
    .eq("user_id", userId)
    .maybeSingle();
  return (data as SubRow | null) ?? null;
}

// Stop a leftover card subscription (e.g. one stuck in "attention" after a
// failed charge) so Paystack can't retry it after the host has paid by transfer.
async function disableCardSubscription(code: string, token: string) {
  try {
    await fetch("https://api.paystack.co/subscription/disable", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ code, token }),
    });
  } catch (err) {
    console.error("[pro-transfer] disable card subscription", err);
  }
}

export type TransferPayment = {
  userId: string;
  reference: string;
  amountKobo: number;
  currency?: string | null;
  channel?: string | null;
  paidAt?: string | null;
  email?: string | null;
  customerCode?: string | null;
  interval: ProInterval;
};

// Grants (or extends) Pro for one paid period. Idempotent: the
// billing_transactions upsert on `reference` is the guard, so the webhook and
// the on-return verify can both call this and the period is only added once.
export async function grantTransferPro(p: TransferPayment): Promise<{ granted: boolean; periodEnd: string | null }> {
  const { data: inserted } = await supabaseAdmin
    .from("billing_transactions" as any)
    .upsert(
      {
        reference: p.reference,
        user_id: p.userId,
        customer_email: p.email ?? null,
        amount_kobo: p.amountKobo,
        currency: p.currency ?? "NGN",
        channel: p.channel ?? null,
        paid_at: p.paidAt ?? new Date().toISOString(),
      },
      { onConflict: "reference", ignoreDuplicates: true },
    )
    .select("reference");
  const isNew = Array.isArray(inserted) && inserted.length > 0;

  const existing = await getSubscriptionRow(p.userId);
  if (!isNew) return { granted: false, periodEnd: existing?.current_period_end ?? null };

  // Extend from the current end if Pro is still running, otherwise from now.
  const now = Date.now();
  const currentEnd = existing?.current_period_end ? new Date(existing.current_period_end).getTime() : 0;
  const stillPro = !!existing && ["active", "non_renewing"].includes(existing.status) && currentEnd > now;
  const periodEnd = new Date((stillPro ? currentEnd : now) + PERIOD_DAYS[p.interval] * DAY_MS).toISOString();

  if (existing?.paystack_subscription_code && existing.paystack_email_token) {
    await disableCardSubscription(existing.paystack_subscription_code, existing.paystack_email_token);
  }

  const patch = {
    status: "active",
    payment_method: "transfer",
    current_period_end: periodEnd,
    cancel_at_period_end: true,
    renewal_reminder_sent_at: null,
    paystack_subscription_code: null,
    paystack_email_token: null,
    paystack_plan_code: null,
    last_transaction_reference: p.reference,
    last_failure_reason: null,
    ...(p.customerCode ? { paystack_customer_code: p.customerCode } : {}),
  };
  if (existing) {
    await supabaseAdmin.from("subscriptions" as any).update(patch).eq("user_id", p.userId);
  } else {
    await supabaseAdmin.from("subscriptions" as any).insert({ user_id: p.userId, ...patch });
  }

  const untilStr = new Date(periodEnd).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const what = p.interval === "annual" ? "1 year" : "1 month";
  await notifyAdmins(
    `💸 Convo: Pro by transfer — ${naira(p.amountKobo)}`,
    `<p><b>${p.email ?? "A user"}</b> paid <b>${naira(p.amountKobo)}</b> for ${what} of Convo Pro (${p.channel ?? "one-off"}).</p>
     <p>Pro until ${untilStr}<br/>Reference: ${p.reference}</p>`,
  );
  await createAdminNotification({
    type: "payment", emailed: true,
    title: `Pro by transfer — ${naira(p.amountKobo)}`,
    body: `${p.email ?? "A user"} paid for ${what} of Pro (${p.channel ?? "one-off"}).`,
    metadata: { reference: p.reference },
  });
  await createAdminNotification({
    userId: p.userId, type: "payment", emailed: true,
    title: "You're on Pro 🎉",
    body: `Your payment of ${naira(p.amountKobo)} was successful. Pro runs until ${untilStr}. No auto-debit: we'll remind you before it ends.`,
    metadata: { reference: p.reference },
  });
  await supabaseAdmin.rpc("qualify_referral" as any, { _referred: p.userId });

  return { granted: true, periodEnd };
}

async function emailUser(userId: string, subject: string, body: string, billingUrl: string) {
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const email = data.user?.email;
  if (!email) return;
  const name = (data.user?.user_metadata as { full_name?: string } | undefined)?.full_name ?? null;
  const { html } = renderTemplateEmail({
    template: { subject, body }, toName: name, vars: {}, joinUrl: billingUrl, registrationUrl: null, ctaLabel: "Renew Pro",
  });
  await sendSmtpMail({ to: email, subject, html, log: { category: "pro_billing", userId } });
}

// Cron task (called from /tick): remind transfer payers a few days before their
// Pro period ends, and mark lapsed periods expired so admin views stay accurate.
export async function runTransferRenewals(origin: string) {
  const billingUrl = `${origin}/dashboard/billing`;
  const now = new Date();
  const nowIso = now.toISOString();
  let reminded = 0;
  let expired = 0;

  const { data: due } = await supabaseAdmin
    .from("subscriptions" as any)
    .select("user_id,current_period_end")
    .eq("payment_method", "transfer")
    .eq("status", "active")
    .is("renewal_reminder_sent_at", null)
    .gt("current_period_end", nowIso)
    .lte("current_period_end", new Date(now.getTime() + REMIND_DAYS_BEFORE * DAY_MS).toISOString())
    .limit(20);
  for (const row of (due ?? []) as unknown as { user_id: string; current_period_end: string }[]) {
    // Claim the row first so an overlapping tick can't send a second reminder.
    const { data: claimed } = await supabaseAdmin
      .from("subscriptions" as any)
      .update({ renewal_reminder_sent_at: nowIso })
      .eq("user_id", row.user_id)
      .is("renewal_reminder_sent_at", null)
      .select("user_id");
    if (!Array.isArray(claimed) || claimed.length === 0) continue;
    const endStr = new Date(row.current_period_end).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    await emailUser(
      row.user_id,
      "Your Convo Pro ends soon",
      `Your Convo Pro ends on ${endStr}.\n\nYou paid by transfer, so nothing renews automatically. Renew from your Billing page, by transfer or card, to keep Pro.\n\nIf you don't renew, your account moves to the Free plan: you won't be able to create automated webinars or change their video, AI replay chat and CSV export switch off, and recordings are kept for 7 days.`,
      billingUrl,
    );
    await createAdminNotification({
      userId: row.user_id, type: "payment", emailed: true,
      title: "Your Pro ends soon",
      body: `Pro ends on ${endStr}. Renew from Billing to keep it.`,
    });
    reminded++;
  }

  const { data: lapsed } = await supabaseAdmin
    .from("subscriptions" as any)
    .update({ status: "expired" })
    .eq("payment_method", "transfer")
    .in("status", ["active", "non_renewing"])
    .lte("current_period_end", nowIso)
    .select("user_id");
  for (const row of (lapsed ?? []) as unknown as { user_id: string }[]) {
    await emailUser(
      row.user_id,
      "Your Convo Pro has ended",
      `Your Convo Pro period has ended and your account is now on the Free plan.\n\nRenew any time from your Billing page, by transfer or card, to get Pro features back.`,
      billingUrl,
    );
    await createAdminNotification({
      userId: row.user_id, type: "payment", emailed: true,
      title: "Your Pro has ended",
      body: "You're on the Free plan now. Renew from Billing any time.",
    });
    expired++;
  }

  return { ok: true, reminded, expired };
}
