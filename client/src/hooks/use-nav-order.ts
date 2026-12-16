import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { readCachedNavOrder, writeCachedNavOrder } from "@/lib/nav-order";

type WidgetPrefs = { navOrder?: string[] };

/**
 * The side menu's saved button order for the signed-in account. It lives in that account's widget preferences, so it
 * follows the account to any device; a copy kept per account on this device puts the menu in place before they load.
 * A change shows at once and is saved a moment after the last one.
 */
export function useNavOrder() {
  const { user } = useAuth();
  const userId = (user as { id?: string } | undefined)?.id;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: prefs, isSuccess } = useQuery<WidgetPrefs>({ queryKey: ["/api/widget-preferences"], staleTime: Infinity, retry: false });
  const order = isSuccess ? prefs?.navOrder : readCachedNavOrder(userId);

  const pending = useRef<{ timer: number; order: string[] } | null>(null);
  const flush = () => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    const { order: next } = pending.current;
    pending.current = null;
    apiRequest("POST", "/api/widget-preferences", { navOrder: next }, { keepalive: true }).catch(() => {
      toast({ title: "Could not save the menu order", description: "It will show in your arrangement here, but may not follow you to other devices.", variant: "destructive" });
    });
  };
  // A change made just before closing the tab or leaving the app is still saved.
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback((next: string[]) => {
    writeCachedNavOrder(userId, next);
    queryClient.setQueryData<WidgetPrefs>(["/api/widget-preferences"], old => ({ ...(old ?? {}), navOrder: next }));
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = { order: next, timer: window.setTimeout(flush, 600) };
  }, [userId, queryClient]); // eslint-disable-line react-hooks/exhaustive-deps

  return { order, save, reset: () => save([]) };
}
