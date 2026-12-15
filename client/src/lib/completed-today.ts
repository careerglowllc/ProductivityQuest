export interface DoneTask {
  id: number;
  title: string;
  emoji?: string | null;
  completedAt?: string | Date | null;
  recurType?: string | null;
  recycledReason?: string | null;
}

/** Midnight to midnight on the device's own calendar day, which is the day the journal entry is filed under. */
export function localDayBounds(now: Date): { start: Date; end: Date } {
  return {
    start: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    end: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  };
}

// A recurring quest is rescheduled instead of archived when it is checked off, so only its completedAt records the day.
const isRecurring = (task: DoneTask) => {
  const normalized = String(task.recurType || "").toLowerCase().replace(/[^a-z-]/g, "");
  return normalized !== "" && normalized !== "one-time";
};

/** Quests checked off today, newest first: one-time quests from the completed archive plus recurring ones still on the list. */
export function completedToday(tasks: readonly DoneTask[], archive: readonly DoneTask[], now: Date): DoneTask[] {
  const { start, end } = localDayBounds(now);
  const stamp = (task: DoneTask) => (task.completedAt ? new Date(task.completedAt).getTime() : NaN);
  const inToday = (task: DoneTask) => stamp(task) >= start.getTime() && stamp(task) < end.getTime();
  const seen = new Set<number>();
  return [
    ...tasks.filter((task) => isRecurring(task) && inToday(task)),
    ...archive.filter((task) => task.recycledReason === "completed" && inToday(task)),
  ]
    .filter((task) => !seen.has(task.id) && !!seen.add(task.id))
    .sort((a, b) => stamp(b) - stamp(a));
}
