// The reminder nudge: one of today's reminders, picked at random, shown in a toast when the app is freshly opened or
// signed into, and again whenever two hours have passed without one while it stays open. Never more than one at a time,
// and never a backlog for the time the app was closed.
export const NUDGE_INTERVAL_MS = 2 * 60 * 60 * 1000;
export const NUDGE_DURATION_MS = 5000;

export type NudgeState = { lastShownAt: number | null; lastId: number | null };

// Kept per account on this device, so two accounts never share a timer.
export const nudgeKey = (userId: string) => `pq-reminder-nudge:${userId}`;

export function readNudgeState(userId: string, storage: Pick<Storage, "getItem"> = localStorage): NudgeState {
  try {
    const parsed = JSON.parse(storage.getItem(nudgeKey(userId)) ?? "null");
    const at = Number(parsed?.at), id = Number(parsed?.id);
    return { lastShownAt: Number.isFinite(at) && at > 0 ? at : null, lastId: Number.isInteger(id) ? id : null };
  } catch {
    return { lastShownAt: null, lastId: null };
  }
}

export function writeNudgeState(userId: string, at: number, id: number, storage: Pick<Storage, "setItem"> = localStorage) {
  try { storage.setItem(nudgeKey(userId), JSON.stringify({ at, id })); } catch { /* storage full or blocked: the next check simply shows again */ }
}

/** Whether to show a nudge now: never into a hidden page; always on a fresh open; otherwise once two hours have passed. */
export function nudgeDue({ freshOpen, lastShownAt, now, visible }: { freshOpen: boolean; lastShownAt: number | null; now: number; visible: boolean }): boolean {
  if (!visible) return false;
  if (freshOpen) return true;
  return lastShownAt === null || now - lastShownAt >= NUDGE_INTERVAL_MS;
}

/** One reminder at random; with more than one, not the same as last time. Null when there are none. */
export function pickReminder<T extends { id: number }>(reminders: readonly T[], random: () => number = Math.random, previousId: number | null = null): T | null {
  if (reminders.length === 0) return null;
  const pool = reminders.length > 1 && previousId !== null ? reminders.filter(r => r.id !== previousId) : reminders;
  const from = pool.length > 0 ? pool : reminders;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

/**
 * Decides when the toast shows, for one page load. `check` returns the reminder to show now, or null: the first check with
 * the page in view after opening or signing in shows one; after that, one once two hours have passed; never while one shows.
 */
export function createNudgeController({ storage, now, visible, random }: {
  storage: Pick<Storage, "getItem" | "setItem">; now: () => number; visible: () => boolean; random: () => number;
}) {
  let greeted: string | null = null;
  let showing = false;
  return {
    check<T extends { id: number }>(userId: string | null, reminders: readonly T[] | undefined): T | null {
      if (!userId || showing || !reminders) return null;
      const state = readNudgeState(userId, storage);
      const at = now();
      if (!nudgeDue({ freshOpen: greeted !== userId, lastShownAt: state.lastShownAt, now: at, visible: visible() })) return null;
      greeted = userId;
      const pick = pickReminder(reminders, random, state.lastId);
      if (!pick) return null;
      writeNudgeState(userId, at, pick.id, storage);
      showing = true;
      return pick;
    },
    closed() { showing = false; },
    signedOut() { greeted = null; showing = false; },
  };
}
