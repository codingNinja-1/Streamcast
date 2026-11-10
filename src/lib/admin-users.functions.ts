import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

export async function assertAdmin(accessToken: string) {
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

// Admin or Support. For the read-only parts of the admin page Support may see.
export async function assertStaff(accessToken: string): Promise<{ userId: string; role: "admin" | "support" }> {
  const supabase = createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data: claims, error } = await supabase.auth.getClaims(accessToken);
  if (error || !claims?.claims?.sub) throw new Error("Unauthorized");
  const userId = claims.claims.sub as string;
  const { data: isAdmin } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin) return { userId, role: "admin" };
  const { data: isSupport } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "support" as any });
  if (isSupport) return { userId, role: "support" };
  throw new Error("Not authorized");
}

export type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  plan: "pro" | "free";
  subscriptionStatus: string | null;
  subscriptionFailureReason: string | null;
  periodEnd: string | null;
  isAdmin: boolean;
  isSupport: boolean;
  webinarCount: number;
  whatsapp: string | null;
  createdAt: string;
};

// Full user directory for the admin dashboard: every account with its plan
// (Pro vs free), role, webinar count and join date. Emails come from auth.users
// (only reachable with the service role), so this must run server-side.
// Support sees it too, to follow up with users.
export const getAdminUsers = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }): Promise<AdminUser[]> => {
    await assertStaff(data.accessToken);

    // 1. All auth users (paginated).
    const authUsers: { id: string; email: string; displayName: string | null; createdAt: string }[] = [];
    for (let page = 1; page <= 50; page++) {
      const { data: res, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw new Error(error.message);
      for (const u of res.users) {
        authUsers.push({
          id: u.id,
          email: u.email ?? "",
          displayName: (u.user_metadata?.display_name as string | undefined) ?? null,
          createdAt: u.created_at,
        });
      }
      if (res.users.length < 200) break;
    }

    // 2. Subscriptions → plan.
    const { data: subs } = await supabaseAdmin
      .from("subscriptions" as any)
      .select("user_id,status,current_period_end,last_failure_reason");
    const subMap = new Map<string, { status: string; periodEnd: string | null; failureReason: string | null }>();
    for (const s of (subs ?? []) as any[]) subMap.set(s.user_id, { status: s.status, periodEnd: s.current_period_end, failureReason: s.last_failure_reason ?? null });

    // 3. Staff roles.
    const { data: roles } = await supabaseAdmin
      .from("user_roles" as any)
      .select("user_id,role")
      .in("role", ["admin", "support"]);
    const adminIds = new Set<string>(((roles ?? []) as any[]).filter((r) => r.role === "admin").map((r) => r.user_id));
    const supportIds = new Set<string>(((roles ?? []) as any[]).filter((r) => r.role === "support").map((r) => r.user_id));

    // 4. Webinar counts per host.
    const { data: wins } = await supabaseAdmin.from("webinars").select("host_id");
    const winCount = new Map<string, number>();
    for (const w of (wins ?? []) as any[]) winCount.set(w.host_id, (winCount.get(w.host_id) ?? 0) + 1);

    // 5. WhatsApp numbers.
    const { data: contacts } = await supabaseAdmin.from("host_contacts" as any).select("user_id,whatsapp");
    const waMap = new Map<string, string>(((contacts ?? []) as any[]).map((c) => [c.user_id, c.whatsapp]));

    const proStatuses = new Set(["active", "non_renewing"]);
    return authUsers
      .map((u) => {
        const sub = subMap.get(u.id);
        const isPro = !!sub && proStatuses.has(sub.status);
        return {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          plan: (isPro ? "pro" : "free") as "pro" | "free",
          subscriptionStatus: sub?.status ?? null,
          subscriptionFailureReason: sub?.failureReason ?? null,
          periodEnd: sub?.periodEnd ?? null,
          isAdmin: adminIds.has(u.id),
          isSupport: supportIds.has(u.id),
          webinarCount: winCount.get(u.id) ?? 0,
          whatsapp: waMap.get(u.id) ?? null,
          createdAt: u.createdAt,
        };
      })
      // Pro first, then newest.
      .sort((a, b) => (a.plan === b.plan ? (a.createdAt < b.createdAt ? 1 : -1) : a.plan === "pro" ? -1 : 1));
  });

// id → { email, isPro } across all auth users (paginated). Used by the audit.
async function loadUserMap(): Promise<Map<string, { email: string; isPro: boolean }>> {
  const map = new Map<string, { email: string; isPro: boolean }>();
  for (let page = 1; page <= 50; page++) {
    const { data: res, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    for (const u of res.users) map.set(u.id, { email: u.email ?? "", isPro: false });
    if (res.users.length < 200) break;
  }
  const { data: subs } = await supabaseAdmin
    .from("subscriptions" as any).select("user_id,status");
  for (const s of (subs ?? []) as any[]) {
    const entry = map.get(s.user_id);
    if (entry && (s.status === "active" || s.status === "non_renewing")) entry.isPro = true;
  }
  return map;
}

export type ReferralAuditRow = {
  referrerId: string;
  referrerEmail: string;
  referrerIsPro: boolean;
  totalReferred: number;
  qualified: number;
  rewarded: number;
  referred: { email: string; isPro: boolean; qualified: boolean; rewarded: boolean; createdAt: string }[];
};

// Who referred whom — grouped by referrer, with each referred user's Pro status
// and whether they've qualified/been rewarded. Admin only.
export const getReferralAudit = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }): Promise<ReferralAuditRow[]> => {
    await assertAdmin(data.accessToken);

    const { data: refs, error } = await supabaseAdmin
      .from("referrals" as any)
      .select("referrer_id,referred_user_id,qualified_at,rewarded_at,created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const rows = (refs ?? []) as any[];
    if (rows.length === 0) return [];

    const users = await loadUserMap();
    const byReferrer = new Map<string, ReferralAuditRow>();
    for (const r of rows) {
      let group = byReferrer.get(r.referrer_id);
      if (!group) {
        const ru = users.get(r.referrer_id);
        group = {
          referrerId: r.referrer_id,
          referrerEmail: ru?.email ?? r.referrer_id,
          referrerIsPro: ru?.isPro ?? false,
          totalReferred: 0, qualified: 0, rewarded: 0, referred: [],
        };
        byReferrer.set(r.referrer_id, group);
      }
      const ru = users.get(r.referred_user_id);
      group.totalReferred++;
      if (r.qualified_at) group.qualified++;
      if (r.rewarded_at) group.rewarded++;
      group.referred.push({
        email: ru?.email ?? r.referred_user_id,
        isPro: ru?.isPro ?? false,
        qualified: !!r.qualified_at,
        rewarded: !!r.rewarded_at,
        createdAt: r.created_at,
      });
    }
    return [...byReferrer.values()].sort((a, b) => b.totalReferred - a.totalReferred);
  });
