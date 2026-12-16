import { commandCategories, type CommandEntry, type DayOverview } from "@shared/command-center";
import { dayEntries } from "@/lib/command-center-days";

type Category = CommandEntry["category"];
export type Weights = DayOverview["weights"];

export const GOAL_LENGTH = 150;

/** `text` cut at a word boundary to about `max` characters, with an ellipsis when it was cut. */
export function shorten(text: string, max = GOAL_LENGTH): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** The main goal an entry states for itself: its mission, else its objective, else its title. */
export const entryGoal = (entry: CommandEntry): string => shorten(entry.briefing?.northStar?.trim() || entry.briefing?.objective?.trim() || entry.title);

export type GoalSummary = { text: string; fromOverview: boolean } | null;

/** One goal per category for a date: the overview's own wording if it has one, else the day's newest entry's, else nothing. */
export function dayGoals(entries: readonly CommandEntry[], date: string | undefined, overview?: Pick<DayOverview, "goals">): Record<Category, GoalSummary> {
  return Object.fromEntries(commandCategories.map(category => {
    const own = overview?.goals?.[category]?.trim();
    if (own) return [category, { text: own, fromOverview: true }];
    const [entry] = dayEntries(entries, date, category);
    return [category, entry ? { text: entryGoal(entry), fromOverview: false } : null];
  })) as Record<Category, GoalSummary>;
}

/** The bars to draw: every category with its percent, biggest first; equal weights keep the tab order. */
export function priorityBars(weights: Weights): Array<{ category: Category; percent: number }> {
  return commandCategories.map(category => ({ category, percent: weights[category] }))
    .sort((a, b) => b.percent - a.percent);
}

export const totalWeights = (weights: Weights) => commandCategories.reduce((sum, category) => sum + (Number(weights[category]) || 0), 0);

export const WORKING_HOURS_PER_DAY = 16;
export const SLEEP_HOURS = 8;
export const HOURS_PER_DAY = WORKING_HOURS_PER_DAY + SLEEP_HOURS;
/** Hours as "6h 24m", "48m" or "2h". */
export function formatHours(hours: number): string {
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}
/** A share of the 16 working hours. */
export const hoursLabel = (percent: number) => formatHours(percent / 100 * WORKING_HOURS_PER_DAY);

export type DaySlice = { key: Category | "sleep"; hours: number; percentOfDay: number };
/** The whole 24-hour day: each category's share of the 16 waking hours, biggest first, then 8 hours of sleep. */
export function dayBreakdown(weights: Weights): DaySlice[] {
  const slice = (key: DaySlice["key"], hours: number): DaySlice => ({ key, hours, percentOfDay: Math.round(hours / HOURS_PER_DAY * 1000) / 10 });
  return [...priorityBars(weights).map(({ category, percent }) => slice(category, percent / 100 * WORKING_HOURS_PER_DAY)), slice("sleep", SLEEP_HOURS)];
}

/** What the priorities are typed in: a percent, or hours or minutes of the 16 waking hours. */
export type EntryUnit = "percent" | "hours" | "minutes";
const UNIT_PER_PERCENT: Record<EntryUnit, number> = { percent: 1, hours: WORKING_HOURS_PER_DAY / 100, minutes: WORKING_HOURS_PER_DAY * 60 / 100 };
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/** Weights as the numbers to show in `unit`: 40% is 6.4 hours or 384 minutes. */
export function weightsInUnit(weights: Weights, unit: EntryUnit): Weights {
  return Object.fromEntries(commandCategories.map(category => [category, round(weights[category] * UNIT_PER_PERCENT[unit], unit === "hours" ? 2 : 1)])) as Weights;
}

/** Amounts typed in `unit` as percents of the 16 waking hours. Hours that add up to 16 give percents that add up to exactly 100. */
export function weightsFromUnit(amounts: Weights, unit: EntryUnit): Weights {
  if (unit === "percent") return { ...amounts };
  const percents = Object.fromEntries(commandCategories.map(category => [category, round((Number(amounts[category]) || 0) / UNIT_PER_PERCENT[unit], 2)])) as Weights;
  const gap = round(100 - totalWeights(percents), 2);
  if (gap !== 0 && Math.abs(gap) <= 0.05) {
    const biggest = commandCategories.reduce((best, category) => percents[category] > percents[best] ? category : best, commandCategories[0]);
    percents[biggest] = round(percents[biggest] + gap, 2);
  }
  return percents;
}

export const evenWeights = (): Weights => ({ finance: 25, "mental-health": 25, fitness: 25, relationships: 25 });
