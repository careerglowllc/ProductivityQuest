import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import type { OverviewLayout } from "@shared/command-center";

type WidgetPrefs = { ccOverview?: OverviewLayout };

/**
 * How the Overview's chart widgets are arranged, kept in the account's widget preferences so it follows the account
 * to any device. A change shows at once and is saved a moment after the last one.
 */
export function useOverviewLayout() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: prefs } = useQuery<WidgetPrefs>({ queryKey: ["/api/widget-preferences"], staleTime: Infinity, retry: false });
  const pending = useRef<{ timer: number; layout: OverviewLayout } | null>(null);
  const flush = () => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    const { layout } = pending.current;
    pending.current = null;
    apiRequest("POST", "/api/widget-preferences", { ccOverview: layout }, { keepalive: true }).catch(() => {
      toast({ title: "Could not save the Overview layout", description: "It shows in your arrangement here, but may not follow you to other devices.", variant: "destructive" });
    });
  };
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useCallback((layout: OverviewLayout) => {
    queryClient.setQueryData<WidgetPrefs>(["/api/widget-preferences"], old => ({ ...(old ?? {}), ccOverview: layout }));
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { layout, timer: window.setTimeout(flush, 600) };
  }, [queryClient]); // eslint-disable-line react-hooks/exhaustive-deps
  return { layout: prefs?.ccOverview, save };
}
