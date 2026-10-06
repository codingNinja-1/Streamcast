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
  contact_whatsapp: string;
  contact_instagram: string;
  contact_tiktok: string;
  contact_x: string;
  contact_email: string;
  meta_pixel_id: string;
  tiktok_pixel_id: string;
  nurture_enabled: boolean;
};

export const APP_CONFIG_DEFAULTS: AppConfig = {
  pro_price_naira: 7000,
  referral_enabled: false,
  referral_threshold: 5,
  referral_reward_period: "month",
  banner_enabled: false,
  banner_message: "",
  banner_variant: "info",
  contact_whatsapp: "",
  contact_instagram: "everconvo",
  contact_tiktok: "everconvo",
  contact_x: "everconvo",
  contact_email: "hello@everconvo.com",
  meta_pixel_id: "",
  tiktok_pixel_id: "",
  nurture_enabled: false,
};

// App-wide config (Pro price, referral program settings). World-readable table,
// so this reads directly. Falls back to sane defaults before it loads.
export function useAppConfig(): AppConfig & { isLoading: boolean } {
  const { data, isLoading } = useQuery({
    queryKey: ["app-config"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_config" as any)
        .select("pro_price_naira,referral_enabled,referral_threshold,referral_reward_period,banner_enabled,banner_message,banner_variant,contact_whatsapp,contact_instagram,contact_tiktok,contact_x,contact_email,meta_pixel_id,tiktok_pixel_id,nurture_enabled")
        .eq("id", true)
        .maybeSingle();
      if (error) throw error;
      return (data as unknown as AppConfig) ?? APP_CONFIG_DEFAULTS;
    },
    staleTime: 60_000,
  });
  return { ...(data ?? APP_CONFIG_DEFAULTS), isLoading };
}

export function formatNaira(n: number) {
  return `₦${n.toLocaleString()}`;
}
