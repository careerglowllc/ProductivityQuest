import { AlertTriangle, Check, Trash2 } from "lucide-react";
import type { WorkoutDraft } from "@shared/fitness-session";
import { draftHasContent, draftLines, formatDayShort, type FitnessDraft, type FitnessKind } from "@/lib/fitness-entry";

const NOUN: Record<FitnessKind, string> = { workout: "workout", meal: "food log" };

// An earlier day that was never ended. Today's log starts fresh above it; this asks whether to save that day as it is
// or throw it away. A day with nothing in it can only be discarded.
export function UnendedDays({ kind, days, onComplete, onDiscard }: {
  kind: FitnessKind;
  days: readonly FitnessDraft[];
  onComplete: (draft: FitnessDraft) => void;
  onDiscard: (draft: FitnessDraft) => void;
}) {
  if (days.length === 0) return null;
  return (
    <section data-testid="unended-days" aria-label={`Earlier ${NOUN[kind]}s that were never ended`} className="mb-4 space-y-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3 sm:p-4">
      {days.map((draft) => {
        const date = formatDayShort(draft.date);
        const lines = draftLines(kind, draft);
        const hasContent = draftHasContent(kind, draft);
        return (
          <div key={draft.id} data-testid="unended-day" role="status">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-200">
              <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
              {draft.reopened ? `Your changes to the ${date} ${NOUN[kind]} were never saved.` : `You didn't end your ${date} ${NOUN[kind]}.`}
            </p>
            {lines.length > 0 && (
              <p data-testid="unended-summary" className="mt-1 text-xs text-slate-300">
                {kind === "workout"
                  ? (draft as WorkoutDraft).summary.exercises.slice(0, 3).map((e) => `${e.name} · ${e.sets.length ? `${e.sets.length} ${e.sets.length === 1 ? "set" : "sets"}` : "warm-up only"}`).join(" · ")
                  : lines.slice(0, 3).map((line) => line.title).join(" · ")}
                {lines.length > 3 ? ` · and ${lines.length - 3} more` : ""}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-400">
              Today's {NOUN[kind]} starts fresh. {draft.reopened ? "Save those changes, or discard them and keep the saved version." : `Mark ${date} complete to save it to your charts as it is, or discard it.`}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="unended-complete"
                disabled={!hasContent}
                onClick={() => onComplete(draft)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-300 px-3 py-1.5 text-sm font-semibold text-slate-900 disabled:opacity-40"
              >
                <Check aria-hidden className="h-4 w-4" /> {draft.reopened ? `Save ${date} changes` : `Mark ${date} complete`}
              </button>
              <button
                type="button"
                data-testid="unended-discard"
                onClick={() => onDiscard(draft)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-300 hover:text-red-300"
              >
                <Trash2 aria-hidden className="h-4 w-4" /> {draft.reopened ? "Discard changes" : `Discard ${date}`}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
