import { useCallback, useEffect, useRef, useState } from "react";
import { NUDGE_DURATION_MS, createNudgeController } from "@/lib/reminder-nudge";

export type NudgeReminder = { id: number; title: string; emoji?: string | null };

// One controller per page load: a new load, or signing in again, counts as a fresh open.
const controller = createNudgeController({
  storage: { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) },
  now: () => Date.now(),
  visible: () => document.visibilityState === "visible",
  random: Math.random,
});

/** The reminder toast's state: shows one on a fresh open or sign-in, and again every two hours the app stays open. */
export function useReminderNudge(userId: string | null, reminders: readonly NudgeReminder[] | undefined) {
  const [current, setCurrent] = useState<NudgeReminder | null>(null);
  const latest = useRef(reminders);
  latest.current = reminders;
  const check = useCallback(() => {
    const pick = controller.check(userId, latest.current);
    if (pick) setCurrent(pick);
  }, [userId]);
  const dismiss = useCallback(() => { controller.closed(); setCurrent(null); }, []);

  useEffect(() => { if (!userId) { controller.signedOut(); setCurrent(null); } }, [userId]);
  // On open once the quests arrive, then every minute and whenever the page comes back into view.
  useEffect(() => { check(); }, [check, reminders]);
  useEffect(() => {
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [check]);
  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(dismiss, NUDGE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [current, dismiss]);

  return { current, dismiss };
}
