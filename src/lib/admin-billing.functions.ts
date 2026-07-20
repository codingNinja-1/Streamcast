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

type LedgerRow = {
  reference: string;
  amount_kobo: number;
  currency: string;
  paid_at: string | null;
  customer_email: string | null;
  channel: string | null;
};

// Revenue data for the admin dashboard, read from our own billing_transactions
// ledger (written by the Paystack webhook on each successful charge). We don't
// query Paystack's list API here: it can't attribute transactions to this app —
// its plan field comes back empty, and customer/metadata heuristics sweep in
// unrelated transactions when the Paystack account is shared across projects.
export const getBillingOverview = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }) => {
    await assertAdmin(data.accessToken);

    const { data: rows, error } = await supabaseAdmin
      .from("billing_transactions" as any)
      .select("reference,amount_kobo,currency,paid_at,customer_email,channel")
      .order("paid_at", { ascending: false });
    if (error) throw new Error(error.message);

    const ledger = (rows ?? []) as unknown as LedgerRow[];
    const totalVolumeKobo = ledger.reduce((sum, t) => sum + t.amount_kobo, 0);

    const transactions: BillingTransaction[] = ledger.slice(0, 15).map((t) => ({
      reference: t.reference,
      amountKobo: t.amount_kobo,
      currency: t.currency,
      status: "success",
      paidAt: t.paid_at,
      customerEmail: t.customer_email,
      channel: t.channel,
    }));

    // Lightweight time-series for the revenue trend chart (paid_at + amount only).
    const series = ledger
      .filter((t) => t.paid_at)
      .map((t) => ({ paidAt: t.paid_at as string, amountKobo: t.amount_kobo }));

    return {
      totalTransactions: ledger.length,
      totalVolumeKobo,
      transactions,
      series,
    };
  });
