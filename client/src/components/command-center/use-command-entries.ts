import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { CommandEntry, CommandEntryInput, DayOverview, DayOverviewInput, RecycledItem } from "@shared/command-center";

const ENTRIES = ["/api/command-center"];
const RECYCLED = ["/api/command-center/recycled"];
const OVERVIEWS = ["/api/command-center/overviews"];

/** The server's message from a failed request ("409: {\"message\":\"…\"}"), or undefined. */
export function serverMessage(error: unknown): string | undefined {
  const text = error instanceof Error ? error.message.replace(/^\d+:\s*/, "") : "";
  try { return JSON.parse(text).message; } catch { return undefined; }
}

export function useCommandEntries() {
  const client = useQueryClient();
  const { toast } = useToast();
  const refresh = async () => { await Promise.all([client.invalidateQueries({ queryKey: ENTRIES }), client.invalidateQueries({ queryKey: RECYCLED })]); };
  const entries = useQuery<CommandEntry[]>({ queryKey: ENTRIES });
  const recycled = useQuery<RecycledItem[]>({ queryKey: RECYCLED });
  const overviews = useQuery<Record<string, DayOverview>>({ queryKey: OVERVIEWS });
  const saveOverview = useMutation({
    mutationFn: async ({ date, input }: { date: string; input: DayOverviewInput }): Promise<DayOverview> =>
      (await apiRequest("PUT", `/api/command-center/overviews/${date}`, input)).json(),
    onSuccess: (overview, { date }) => { client.setQueryData<Record<string, DayOverview>>(OVERVIEWS, old => ({ ...(old ?? {}), [date]: overview })); },
  });
  const save = useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: CommandEntryInput }): Promise<CommandEntry> => {
      const response = await apiRequest(id ? "PATCH" : "POST", id ? `/api/command-center/${encodeURIComponent(id)}` : "/api/command-center", input);
      return response.json();
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["/api/command-center"] }); },
  });
  // Deleting an entry or one of its sections puts it in the Recycled bin; the bin id is what Undo restores.
  const remove = useMutation({
    mutationFn: async (id: string): Promise<{ recycledId: number }> => (await apiRequest("DELETE", `/api/command-center/${encodeURIComponent(id)}`)).json(),
    onSuccess: refresh,
  });
  const removeSection = useMutation({
    mutationFn: async ({ id, blockId, label }: { id: string; blockId: string; label: string }): Promise<{ recycledId: number }> =>
      (await apiRequest("POST", `/api/command-center/${encodeURIComponent(id)}/sections/${encodeURIComponent(blockId)}/recycle`, { label })).json(),
    onSuccess: refresh,
  });
  const restoreRecycled = useMutation({
    mutationFn: async (recycledId: number): Promise<{ entry: CommandEntry }> => (await apiRequest("POST", `/api/command-center/recycled/${recycledId}/restore`)).json(),
    onSuccess: refresh,
  });
  // Puts an entry back exactly as it was: Undo after an edit or a delete.
  const restore = useMutation({
    mutationFn: async (entry: CommandEntry) => { await apiRequest("PUT", `/api/command-center/${encodeURIComponent(entry.id)}/restore`, entry); },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["/api/command-center"] }); },
  });
  // Saves only the section order and which sections are folded, and updates the cached entry in place so the page does not reload around a drag.
  const layout = useMutation({
    mutationFn: async ({ id, layout, collapsed }: { id: string; layout: string[]; collapsed?: string[] }) => { await apiRequest("PATCH", `/api/command-center/${encodeURIComponent(id)}/layout`, { layout, collapsed }, { keepalive: true }); },
    onSuccess: (_data, { id, layout, collapsed }) => {
      client.setQueryData<CommandEntry[]>(["/api/command-center"], old => old?.map(entry => entry.id === id ? { ...entry, layout, ...(collapsed ? { collapsed } : {}) } : entry));
    },
    onError: () => { toast({ title: "Could not save the section order", description: "Your arrangement is showing here but may not be remembered. Move a section again to retry.", variant: "destructive" }); },
  });
  return { entries, recycled, overviews, saveOverview, save, remove, removeSection, restoreRecycled, restore, layout };
}
