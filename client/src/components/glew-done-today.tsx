import { useEffect, useState } from "react";
import { Check, CheckCheck, ChevronDown, ChevronRight } from "lucide-react";
import { useCompletedToday } from "@/hooks/use-completed-today";
import { RECENT_HOURS, type DoneTask } from "@/lib/completed-today";

const OPEN_KEY = "glewDoneTodayOpen";

/** The line under the heading, which meets the day where it is: nothing yet, a little, or a lot. */
export function doneTodayLine(count: number): string {
  if (count === 0) return "Nothing checked off in the past 18 hours. The day isn't over, and the smallest finished thing still counts. It will land here.";
  if (count === 1) return "One thing done, and it's on the page. That counts.";
  if (count < 5) return "A few steady steps, each one a thing you said you'd do and did. Notice them.";
  return "That's a full day of showing up. Let it count when you write your Wins.";
}

const fmtTime = (value: DoneTask["completedAt"]) => {
  const date = value ? new Date(value) : null;
  return date && !isNaN(date.getTime()) ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
};

export function GlewDoneTodayView({ items, isLoading = false, isError = false }: { items: readonly DoneTask[]; isLoading?: boolean; isError?: boolean }) {
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== "false");
  useEffect(() => { localStorage.setItem(OPEN_KEY, String(open)); }, [open]);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section data-testid="glew-done-today" className="mb-6 rounded-xl border border-[var(--jrnl-line)] bg-[var(--jrnl-paper)] shadow-[var(--jrnl-shadow)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="glew-done-today-list"
        className="dash-focus flex w-full items-center gap-3 rounded-xl p-[17px] text-left"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--jrnl-sage-soft)] text-[var(--jrnl-sage-deep)]">
          <CheckCheck aria-hidden className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="jrnl-display block text-[11px] font-bold uppercase tracking-[0.11em] text-[var(--jrnl-rose)]">Today's accomplishments · past {RECENT_HOURS} hours</span>
          <span className="jrnl-display block text-[22px] leading-tight text-[var(--jrnl-ink)]">
            Look at what you <em className="italic text-[var(--jrnl-rose)]">finished.</em>
          </span>
        </span>
        {!isLoading && !isError && (
          <span data-testid="glew-done-count" className="shrink-0 rounded-full bg-[var(--jrnl-sage-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--jrnl-sage-deep)]">
            {items.length} {items.length === 1 ? "quest" : "quests"} done
          </span>
        )}
        <Chevron aria-hidden className="h-4 w-4 shrink-0 text-[var(--jrnl-muted)]" />
      </button>
      {open && (
        <div id="glew-done-today-list" className="border-t border-[var(--jrnl-line)] px-[17px] pb-4 pt-3">
          {isLoading ? (
            <p className="text-[13px] text-[var(--jrnl-muted)]">Gathering up your day…</p>
          ) : isError ? (
            <p role="alert" className="text-[13px] text-[var(--jrnl-muted)]">Couldn't gather today's finished quests just now. Reload the page to try again.</p>
          ) : (
            <>
              <p className="text-[13px] text-[var(--jrnl-muted)]">{doneTodayLine(items.length)}</p>
              {items.length > 0 && (
                <ul className="mt-3 max-h-72 space-y-1.5 overflow-y-auto">
                  {items.map((task) => (
                    <li key={task.id} className="flex items-start gap-2.5 rounded-lg bg-[var(--jrnl-paper-2)] px-3 py-2">
                      <span aria-hidden className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--jrnl-sage)] text-[#ffffff]">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                      <span className="min-w-0 flex-1 text-[13px] text-[var(--jrnl-ink)]">{task.emoji ? `${task.emoji} ` : ""}{task.title}</span>
                      <time dateTime={new Date(task.completedAt ?? 0).toISOString()} className="shrink-0 text-[11px] text-[var(--jrnl-muted)]">{fmtTime(task.completedAt)}</time>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

// Between the category legend and the composer, so the day's wins are in view while you write yours.
export function GlewDoneToday() {
  const done = useCompletedToday();
  return <GlewDoneTodayView {...done} />;
}
