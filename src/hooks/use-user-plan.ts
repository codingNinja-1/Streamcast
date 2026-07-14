import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export function useUserPlan() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["user-plan", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_user_plan" as any, { _user_id: user!.id });
      if (error) throw error;
      return (data as "free" | "pro") ?? "free";
    },
    staleTime: 5 * 60 * 1000,
  });
  return { plan: data ?? "free", isPro: data === "pro", isLoading };
}
