import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { completedToday, localDayBounds, type DoneTask } from "@/lib/completed-today";

/** The quests checked off today (device day), for the Daily GLEW "finished today" card. */
export function useCompletedToday() {
  const since = localDayBounds(new Date()).start.toISOString();

  const tasks = useQuery<DoneTask[]>({ queryKey: ["/api/tasks"] });
  // Only today's completions are needed, so ask for just those rather than the whole archive.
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

  const items = useMemo(
    () => completedToday(Array.isArray(tasks.data) ? tasks.data : [], archive.data?.tasks ?? [], new Date()),
    [tasks.data, archive.data, since],
  );
  return { items, isLoading: tasks.isLoading || archive.isLoading, isError: tasks.isError || archive.isError };
}
