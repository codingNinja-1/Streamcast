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

export type AdminUser = {
  id: string;
  email: string;
  displayName: string | null;
  plan: "pro" | "free";
  subscriptionStatus: string | null;
  periodEnd: string | null;
  isAdmin: boolean;
  webinarCount: number;
  createdAt: string;
};

// Full user directory for the admin dashboard: every account with its plan
// (Pro vs free), role, webinar count and join date. Emails come from auth.users
// (only reachable with the service role), so this must run server-side.
export const getAdminUsers = createServerFn({ method: "POST" })
  .inputValidator(z.object({ accessToken: z.string().min(1) }).parse)
  .handler(async ({ data }): Promise<AdminUser[]> => {
    await assertAdmin(data.accessToken);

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
      .select("user_id,status,current_period_end");
    const subMap = new Map<string, { status: string; periodEnd: string | null }>();
    for (const s of (subs ?? []) as any[]) subMap.set(s.user_id, { status: s.status, periodEnd: s.current_period_end });

    // 3. Admin roles.
    const { data: roles } = await supabaseAdmin
      .from("user_roles" as any)
      .select("user_id,role")
      .eq("role", "admin");
    const adminIds = new Set<string>(((roles ?? []) as any[]).map((r) => r.user_id));

    // 4. Webinar counts per host.
    const { data: wins } = await supabaseAdmin.from("webinars").select("host_id");
    const winCount = new Map<string, number>();
    for (const w of (wins ?? []) as any[]) winCount.set(w.host_id, (winCount.get(w.host_id) ?? 0) + 1);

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
          periodEnd: sub?.periodEnd ?? null,
          isAdmin: adminIds.has(u.id),
          webinarCount: winCount.get(u.id) ?? 0,
          createdAt: u.createdAt,
        };
      })
      // Pro first, then newest.
      .sort((a, b) => (a.plan === b.plan ? (a.createdAt < b.createdAt ? 1 : -1) : a.plan === "pro" ? -1 : 1));
  });
