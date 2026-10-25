import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertAdmin } from "@/lib/admin-users.functions";

// Convo Bill (bill.everconvo.com) sign-ups for the admin dashboard. The bill_*
// tables have no browser access at all (RLS with no policies), so this reads
// them with the service role after checking the caller is an admin.

export type BillAdminUser = {
  email: string;
  name: string | null;
  confirmed: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  invoices: number;
  invoicedTotal: number;   // sum of saved invoice totals in NGN (other currencies left out)
  lastInvoiceAt: string | null;
  business: string | null;
};

export type BillOverview = {
  total: number;
  confirmed: number;
  last24h: number;
  last7d: number;
  invoices: number;
  usersWithInvoices: number;
  users: BillAdminUser[];
};

export const getBillOverview = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }): Promise<BillOverview> => {
    await assertAdmin(data.accessToken);

    const [{ data: users, error: uErr }, { data: invoices, error: iErr }, { data: profiles }] = await Promise.all([
      supabaseAdmin.from("bill_users" as any).select("id,email,name,confirmed_at,created_at,last_sign_in_at").order("created_at", { ascending: false }).limit(5000),
      supabaseAdmin.from("bill_invoices" as any).select("user_id,total,currency,updated_at").limit(50000),
      supabaseAdmin.from("bill_profiles" as any).select("user_id,data->biz->>name").limit(5000),
    ]);
    if (uErr) throw new Error(uErr.message);
    if (iErr) throw new Error(iErr.message);

    const inv = new Map<string, { n: number; ngn: number; last: string | null }>();
    for (const i of (invoices ?? []) as any[]) {
      const e = inv.get(i.user_id) ?? { n: 0, ngn: 0, last: null };
      e.n++;
      if ((i.currency ?? "NGN") === "NGN") e.ngn += Number(i.total) || 0;
      if (!e.last || i.updated_at > e.last) e.last = i.updated_at;
      inv.set(i.user_id, e);
    }
    const biz = new Map<string, string | null>(((profiles ?? []) as any[]).map((p) => [p.user_id, p.name ?? null]));

    const now = Date.now();
    const list: BillAdminUser[] = ((users ?? []) as any[]).map((u) => ({
      email: u.email,
      name: u.name ?? null,
      confirmed: !!u.confirmed_at,
      createdAt: u.created_at,
      lastSignInAt: u.last_sign_in_at ?? null,
      invoices: inv.get(u.id)?.n ?? 0,
      invoicedTotal: Math.round((inv.get(u.id)?.ngn ?? 0) * 100) / 100,
      lastInvoiceAt: inv.get(u.id)?.last ?? null,
      business: biz.get(u.id) ?? null,
    }));

    return {
      total: list.length,
      confirmed: list.filter((u) => u.confirmed).length,
      last24h: list.filter((u) => now - new Date(u.createdAt).getTime() < 86_400_000).length,
      last7d: list.filter((u) => now - new Date(u.createdAt).getTime() < 7 * 86_400_000).length,
      invoices: (invoices ?? []).length,
      usersWithInvoices: inv.size,
      users: list,
    };
  });
