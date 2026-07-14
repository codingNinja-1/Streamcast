import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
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

export type BillingTransaction = {
  reference: string;
  amountKobo: number;
  currency: string;
  status: string;
  paidAt: string | null;
  customerEmail: string | null;
  channel: string | null;
};

type PaystackTx = {
  reference: string;
  amount: number;
  currency: string;
  status: string;
  paid_at: string | null;
  channel: string | null;
  customer?: { email?: string };
  plan?: string | { plan_code?: string } | null;
};

function txPlanCode(t: PaystackTx): string | null {
  if (!t.plan) return null;
  return typeof t.plan === "string" ? t.plan : t.plan.plan_code ?? null;
}

// Live revenue data from Paystack for the admin dashboard, restricted to
// transactions on THIS app's plan — the Paystack account may hold unrelated
// transactions (other projects, test data), so account-wide totals would lie.
// Amounts are in kobo (divide by 100 for naira), same unit Paystack uses.
export const getBillingOverview = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Paystack is not configured");
    const planCode = process.env.PAYSTACK_PLAN_CODE;
    if (!planCode) throw new Error("Paystack plan is not configured");
    const headers = { Authorization: `Bearer ${secret}` };

    // Paginate through recent transactions (up to 500) and keep only this
    // app's plan. Low-volume-friendly; revisit if transaction count grows.
    const planTxs: PaystackTx[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await fetch(`https://api.paystack.co/transaction?perPage=100&page=${page}`, { headers });
      const json = (await res.json()) as { status: boolean; data?: PaystackTx[] };
      const rows = json.data ?? [];
      planTxs.push(...rows.filter((t) => txPlanCode(t) === planCode));
      if (rows.length < 100) break;
    }

    const successful = planTxs.filter((t) => t.status === "success");
    const totalVolumeKobo = successful.reduce((sum, t) => sum + t.amount, 0);

    const transactions: BillingTransaction[] = planTxs.slice(0, 15).map((t) => ({
      reference: t.reference,
      amountKobo: t.amount,
      currency: t.currency,
      status: t.status,
      paidAt: t.paid_at,
      customerEmail: t.customer?.email ?? null,
      channel: t.channel,
    }));

    return {
      totalTransactions: successful.length,
      totalVolumeKobo,
      transactions,
    };
  });
