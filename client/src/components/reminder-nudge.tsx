import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BellRing, X } from "lucide-react";
import { remindersForToday } from "@shared/quest-schedule";
import { useAuth } from "@/hooks/useAuth";
import { useReminderNudge, type NudgeReminder } from "@/hooks/use-reminder-nudge";
import { NUDGE_DURATION_MS } from "@/lib/reminder-nudge";

// The toast itself: drops in from the top, closes itself after five seconds, or earlier with the close button.
export function ReminderNudgeToast({ reminder, onClose }: { reminder: NudgeReminder; onClose: () => void }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      role="status"
      aria-live="polite"
      data-testid="reminder-nudge"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -24 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="pointer-events-auto relative w-[min(92vw,420px)] overflow-hidden rounded-xl border border-[var(--dash-line-strong)] bg-[var(--dash-surface)] text-[var(--dash-ink)] shadow-xl"
    >
      <div className="flex items-start gap-3 py-3 pl-4 pr-2">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--dash-violet-soft)] text-[var(--dash-violet)]">
          <BellRing aria-hidden className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="dash-mono text-[10px] uppercase tracking-wide text-[var(--dash-muted)]">Reminder</p>
          <p className="mt-0.5 break-words text-[15px] font-semibold leading-snug">{reminder.emoji ? `${reminder.emoji} ` : ""}{reminder.title}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close reminder"
          className="dash-focus grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--dash-muted)] transition-colors hover:bg-[var(--dash-surface-2)] hover:text-[var(--dash-ink)]"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <motion.span
        aria-hidden
        className="absolute bottom-0 left-0 h-[3px] w-full origin-left bg-[var(--dash-violet)]"
        initial={{ scaleX: 1 }}
        animate={{ scaleX: reduced ? 1 : 0 }}
        transition={{ duration: NUDGE_DURATION_MS / 1000, ease: "linear" }}
      />
    </motion.div>
  );
}

// Mounted once for the whole app; quiet until someone is signed in and has reminders for today.
export function ReminderNudge() {
  const { user } = useAuth();
  const userId = (user as { id?: string } | undefined)?.id ?? null;
  const { data: tasks } = useQuery<any[]>({ queryKey: ["/api/tasks"], enabled: !!userId });
  const reminders = useMemo(() => (tasks ? remindersForToday(tasks, new Date()) : undefined), [tasks]);
  const { current, dismiss } = useReminderNudge(userId, reminders);
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[200] flex justify-center" style={{ top: "calc(env(safe-area-inset-top, 0px) + 12px)" }}>
      <AnimatePresence>{current && <ReminderNudgeToast key={`${current.id}`} reminder={current} onClose={dismiss} />}</AnimatePresence>
    </div>
  );
}
