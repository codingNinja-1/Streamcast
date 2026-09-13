import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AppConfig = {
  pro_price_naira: number;
  referral_enabled: boolean;
  referral_threshold: number;
  referral_reward_period: "week" | "month";
  banner_enabled: boolean;
  banner_message: string;
  banner_variant: "info" | "warning" | "success";
};

export const APP_CONFIG_DEFAULTS: AppConfig = {
  pro_price_naira: 5000,
  referral_enabled: false,
  referral_threshold: 5,
  referral_reward_period: "month",
  banner_enabled: false,
  banner_message: "",
  banner_variant: "info",
};

// App-wide config (Pro price, referral program settings). World-readable table,
// so this reads directly. Falls back to sane defaults before it loads.
export function useAppConfig(): AppConfig & { isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ["app-config"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_config" as any)
        .select("pro_price_naira,referral_enabled,referral_threshold,referral_reward_period,banner_enabled,banner_message,banner_variant")
        .eq("id", true)
        .maybeSingle();
      if (error) throw error;
      return (data as AppConfig) ?? APP_CONFIG_DEFAULTS;
    },
    staleTime: 60_000,
  });
  return { ...(data ?? APP_CONFIG_DEFAULTS), isLoading };
}

export function formatNaira(n: number) {
  return `₦${n.toLocaleString()}`;
}
