import { isMealSummary, isWorkoutSummary, parseDraft, type ClosedMark, type MealDraft, type SessionDraft, type WorkoutDraft } from "@shared/fitness-session";
import type { ParsedMeal, ParsedWorkout } from "@shared/fitness-log";

// The open day is saved after every change under the synced "workout-" / "calories-" prefixes, so it is not lost when the
// page closes and follows the account to another device (see client/src/lib/synced-storage.ts).
export const WORKOUT_DRAFT_KEY = "workout-session-v1";
export const MEAL_DRAFT_KEY = "calories-session-v1";
// Earlier days left open, waiting to be marked complete or discarded, and the days already ended or discarded.
export const WORKOUT_UNENDED_KEY = "workout-session-unended-v1";
export const WORKOUT_CLOSED_KEY = "workout-session-closed-v1";
export const MEAL_UNENDED_KEY = "calories-session-unended-v1";
export const MEAL_CLOSED_KEY = "calories-session-closed-v1";

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function write(key: string, draft: unknown | null): void {
  try {
    if (draft === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(draft));
  } catch { /* storage full or blocked */ }
}

function readList(key: string): unknown[] {
  try {
    const value = JSON.parse(read(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}

export const loadWorkoutDraft = (): WorkoutDraft | null => parseDraft(read(WORKOUT_DRAFT_KEY), isWorkoutSummary);
export const saveWorkoutDraft = (draft: WorkoutDraft | null): void => write(WORKOUT_DRAFT_KEY, draft);
export const loadMealDraft = (): MealDraft | null => parseDraft(read(MEAL_DRAFT_KEY), isMealSummary);
export const saveMealDraft = (draft: MealDraft | null): void => write(MEAL_DRAFT_KEY, draft);

// Everything stored about a kind's open days: the one being logged, earlier ones left open, and the closed marks.
export interface DayStore<T extends { date: string }> {
  loadOpen(): SessionDraft<T> | null;
  saveOpen(draft: SessionDraft<T> | null): void;
  loadUnended(): SessionDraft<T>[];
  saveUnended(days: readonly SessionDraft<T>[]): void;
  loadMarks(): ClosedMark[];
  saveMarks(marks: readonly ClosedMark[]): void;
}

function dayStore<T extends { date: string }>(openKey: string, unendedKey: string, closedKey: string, valid: (summary: unknown) => summary is T): DayStore<T> {
  return {
    loadOpen: () => parseDraft(read(openKey), valid),
    saveOpen: (draft) => write(openKey, draft),
    loadUnended: () => readList(unendedKey).map((value) => parseDraft(JSON.stringify(value), valid)).filter((d): d is SessionDraft<T> => d !== null),
    saveUnended: (days) => write(unendedKey, days.length ? days : null),
    loadMarks: () => readList(closedKey).filter((m): m is ClosedMark => !!m && typeof (m as ClosedMark).id === "string" && typeof (m as ClosedMark).at === "string"),
    saveMarks: (marks) => write(closedKey, marks.length ? marks : null),
  };
}

export const workoutDays = dayStore<ParsedWorkout>(WORKOUT_DRAFT_KEY, WORKOUT_UNENDED_KEY, WORKOUT_CLOSED_KEY, isWorkoutSummary);
export const mealDays = dayStore<ParsedMeal>(MEAL_DRAFT_KEY, MEAL_UNENDED_KEY, MEAL_CLOSED_KEY, isMealSummary);
