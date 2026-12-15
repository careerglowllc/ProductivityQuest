import { useEffect, useState } from "react";
import { BellRing, ChevronDown, ChevronRight } from "lucide-react";
import { dateReminderLabel } from "@shared/quest-schedule";

type StripReminder = { id: number; title: string; emoji?: string | null; questType?: string | null; reminderMode?: string | null; dueDate?: string | Date | null };

// The collapsible reminders strip on the Quests and Calendar pages. Open by default; the choice is remembered across both.
export function RemindersStrip({ reminders, now, onOpen, className = "" }: {
  reminders: readonly StripReminder[]; now: Date; onOpen: (id: number) => void; className?: string;
}) {
  const [open, setOpen] = useState(() => localStorage.getItem("remindersOpen") !== "false");
  useEffect(() => { localStorage.setItem("remindersOpen", String(open)); }, [open]);
  if (reminders.length === 0) return null;
  return (
    <section data-testid="reminders-strip" className={`rounded-[10px] border border-[var(--dash-line)] bg-[var(--dash-surface)] px-3 py-1.5 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="reminders-list"
        className="dash-focus flex w-full items-center gap-1.5 rounded text-left"
      >
        {open
          ? <ChevronDown aria-hidden className="h-3 w-3 text-[var(--dash-muted)]" />
          : <ChevronRight aria-hidden className="h-3 w-3 text-[var(--dash-muted)]" />}
        <BellRing aria-hidden className="h-3 w-3 text-[var(--dash-muted)]" />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--dash-muted)]">Reminders</span>
        <span className="dash-mono text-[11px] text-[var(--dash-muted)]">{reminders.length}</span>
      </button>
      {open && (
        <ul id="reminders-list" className="mt-1.5 flex max-h-28 flex-wrap gap-x-3 gap-y-1 overflow-y-auto">
          {reminders.map((task) => (
            <li key={task.id} className="max-w-full">
              <button
                type="button"
                onClick={() => onOpen(task.id)}
                title={task.title}
                className="dash-focus max-w-full truncate rounded text-[11px] leading-tight text-[var(--dash-ink)] hover:text-[var(--dash-violet)] hover:underline"
              >
                {task.emoji ? `${task.emoji} ` : ""}{task.title}
                {dateReminderLabel(task, now) && (
                  <span data-testid="reminder-day-label" className="ml-1 font-semibold text-[var(--dash-amber)]">· {dateReminderLabel(task, now)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
