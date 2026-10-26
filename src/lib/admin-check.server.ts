import { supabaseAdmin } from "@/integrations/supabase/client.server";

// True when the user has the admin role. Admins may edit any host's webinar,
// so host-only server functions let them through as well.
export async function isAdminUser(userId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.rpc("has_role", { _user_id: userId, _role: "admin" });
  return !!data;
}
