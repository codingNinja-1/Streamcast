import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

// The signed-in user's staff role. Admins can do everything; Support sees a
// read-only part of the admin page (20261110150000_support_role).
export function useIsAdmin() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["is-admin", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const [admin, support] = await Promise.all([
        supabase.rpc("has_role", { _user_id: user!.id, _role: "admin" }),
        // Before the role exists the call errors; treat that as "not support".
        supabase.rpc("has_role", { _user_id: user!.id, _role: "support" as any }),
      ]);
      if (admin.error) throw admin.error;
      return { isAdmin: !!admin.data, isSupport: !support.error && !!support.data };
    },
    staleTime: 5 * 60 * 1000,
  });
  return { isAdmin: !!data?.isAdmin, isSupport: !data?.isAdmin && !!data?.isSupport, isLoading };
}
