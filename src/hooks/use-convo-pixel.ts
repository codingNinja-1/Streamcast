import { useCallback, useEffect } from "react";
import { useAppConfig } from "@/hooks/use-app-config";
import { trackPixels, type PixelEvent } from "@/lib/pixels";

// Convo's own marketing pixels (set in Admin > Marketing pixels). Fires a
// PageView for the page that mounts it and returns a tracker for conversions.
// Used only on Convo's marketing pages, never on a host's webinar pages.
export function useConvoPixel() {
  const cfg = useAppConfig();
  const meta = cfg.meta_pixel_id;
  const tiktok = cfg.tiktok_pixel_id;

  useEffect(() => {
    if (cfg.isLoading || (!meta && !tiktok)) return;
    trackPixels({ meta, tiktok }, "PageView");
  }, [cfg.isLoading, meta, tiktok]);

  return useCallback(
    (event: Exclude<PixelEvent, "PageView">, params?: { value?: number; currency?: string }) => {
      if (!meta && !tiktok) return;
      trackPixels({ meta, tiktok }, event, params);
    },
    [meta, tiktok],
  );
}
