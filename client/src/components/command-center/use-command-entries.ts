import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { CommandEntry, CommandEntryInput } from "@shared/command-center";

export function useCommandEntries() {
  const client = useQueryClient();
  const { toast } = useToast();
  const entries = useQuery<CommandEntry[]>({ queryKey: ["/api/command-center"] });
  const save = useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: CommandEntryInput }): Promise<CommandEntry> => {
      const response = await apiRequest(id ? "PATCH" : "POST", id ? `/api/command-center/${encodeURIComponent(id)}` : "/api/command-center", input);
      return response.json();
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["/api/command-center"] }); },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/command-center/${encodeURIComponent(id)}`); },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ["/api/command-center"] }); },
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
  return { entries, save, remove, restore, layout };
}
