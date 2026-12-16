export interface DoneTask {
  id: number;
  title: string;
  emoji?: string | null;
  completedAt?: string | Date | null;
  recurType?: string | null;
  recycledReason?: string | null;
}

/** How far back the Daily GLEW "finished" card looks, so a check-in at 1 AM still sees the day it is closing out. */
export const RECENT_HOURS = 18;
const HOUR_MS = 3_600_000;

export const recentWindowStart = (now: Date): Date => new Date(now.getTime() - RECENT_HOURS * HOUR_MS);

/**
 * Where to ask the server from: midnight (device time) of the day the window starts in. It only changes once a day, so the
 * query is not re-keyed as time passes, and the window then trims what comes back.
 */
export function fetchSinceFor(now: Date): Date {
  const start = recentWindowStart(now);
  return new Date(start.getFullYear(), start.getMonth(), start.getDate());
}

// A recurring quest is rescheduled instead of archived when it is checked off, so only its completedAt records when.
const isRecurring = (task: DoneTask) => {
  const normalized = String(task.recurType || "").toLowerCase().replace(/[^a-z-]/g, "");
  return normalized !== "" && normalized !== "one-time";
};

/** Quests checked off in the last 18 hours, newest first: one-time quests from the completed archive plus recurring ones still on the list. */
export function completedRecently(tasks: readonly DoneTask[], archive: readonly DoneTask[], now: Date): DoneTask[] {
  const start = recentWindowStart(now).getTime();
  const stamp = (task: DoneTask) => (task.completedAt ? new Date(task.completedAt).getTime() : NaN);
  const inWindow = (task: DoneTask) => stamp(task) >= start;
  const seen = new Set<number>();
  return [
    ...tasks.filter((task) => isRecurring(task) && inWindow(task)),
    ...archive.filter((task) => task.recycledReason === "completed" && inWindow(task)),
  ]
    .filter((task) => !seen.has(task.id) && !!seen.add(task.id))
    .sort((a, b) => stamp(b) - stamp(a));
}
