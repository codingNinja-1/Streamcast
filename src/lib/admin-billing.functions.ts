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

// Live revenue data from Paystack for the admin dashboard. Amounts are in
// kobo (divide by 100 for naira) — same unit Paystack uses everywhere.
export const getBillingOverview = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new Error("Paystack is not configured");
    const headers = { Authorization: `Bearer ${secret}` };

    const [totalsRes, txRes] = await Promise.all([
      fetch("https://api.paystack.co/transaction/totals", { headers }),
      fetch("https://api.paystack.co/transaction?perPage=15", { headers }),
    ]);

    const totalsJson = (await totalsRes.json()) as {
      status: boolean;
      data?: { total_transactions: number; total_volume: number; pending_transfers?: number };
    };
    const txJson = (await txRes.json()) as {
      status: boolean;
      data?: {
        reference: string;
        amount: number;
        currency: string;
        status: string;
        paid_at: string | null;
        channel: string | null;
        customer?: { email?: string };
      }[];
    };

    const transactions: BillingTransaction[] = (txJson.data ?? []).map((t) => ({
      reference: t.reference,
      amountKobo: t.amount,
      currency: t.currency,
      status: t.status,
      paidAt: t.paid_at,
      customerEmail: t.customer?.email ?? null,
      channel: t.channel,
    }));

    return {
      totalTransactions: totalsJson.data?.total_transactions ?? 0,
      totalVolumeKobo: totalsJson.data?.total_volume ?? 0,
      transactions,
    };
  });
