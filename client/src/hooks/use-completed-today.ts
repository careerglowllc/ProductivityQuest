import { useQuery } from "@tanstack/react-query";
import { completedRecently, fetchSinceFor, type DoneTask } from "@/lib/completed-today";

/** The quests checked off in the last 18 hours, for the Daily GLEW "finished" card. */
export function useCompletedToday() {
  const now = new Date();
  const since = fetchSinceFor(now).toISOString();

  const tasks = useQuery<DoneTask[]>({ queryKey: ["/api/tasks"] });
  // Only recent completions are needed, so ask for just those rather than the whole archive.
  const archive = useQuery<{ tasks: DoneTask[] }>({
    queryKey: ["/api/completed-tasks", { since }],
    queryFn: async () => {
      const response = await fetch(`/api/completed-tasks?${new URLSearchParams({ since, limit: "200" })}`, { credentials: "include" });
      if (!response.ok) throw new Error("Unable to load today's completed quests");
      return response.json();
    },
    // Checking a quest off elsewhere doesn't invalidate this key, so look again each time the page opens.
    refetchOnMount: "always",
  });

  const items = completedRecently(Array.isArray(tasks.data) ? tasks.data : [], archive.data?.tasks ?? [], now);
  return { items, isLoading: tasks.isLoading || archive.isLoading, isError: tasks.isError || archive.isError };
}
