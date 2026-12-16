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
  return periodBreakdown([weights]);
}

/** The same for several days at once: each category's waking hours added up, biggest first, then 8 hours of sleep for every day. */
export function periodBreakdown(days: readonly Weights[]): DaySlice[] {
  const total = days.length * HOURS_PER_DAY;
  const slice = (key: DaySlice["key"], hours: number): DaySlice => ({ key, hours, percentOfDay: Math.round(hours / total * 1000) / 10 });
  const hours = (category: Category) => days.reduce((sum, weights) => sum + weights[category] / 100 * WORKING_HOURS_PER_DAY, 0);
  const ranked = commandCategories.map(category => ({ category, hours: hours(category) })).sort((a, b) => b.hours - a.hours);
  return [...ranked.map(({ category, hours: h }) => slice(category, h)), slice("sleep", days.length * SLEEP_HOURS)];
}

/** The seven dates, Monday to Sunday, of the week that holds `date`. */
export function weekDates(date: string): string[] {
  const day = new Date(`${date}T12:00:00Z`);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => new Date(day.getTime() + (i - sinceMonday) * 86_400_000).toISOString().slice(0, 10));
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

const PRECISION: Record<EntryUnit, number> = { percent: 0.1, hours: 0.01, minutes: 1 };
const TARGET: Record<EntryUnit, number> = { percent: 100, hours: WORKING_HOURS_PER_DAY, minutes: WORKING_HOURS_PER_DAY * 60 };

/**
 * Sets one amount and spreads what is left of the day over the others, in step with what they were in `base`, so the
 * total stays whole. A locked amount stays as it was and takes none of it. The changed amount is held to what the
 * locked ones leave; when every other amount is locked there is nobody to give or take, and only it changes.
 */
export function rebalanceAmounts(base: Weights, changed: Category, value: number, locked: readonly Category[], unit: EntryUnit): Weights {
  const step = PRECISION[unit], decimals = unit === "hours" ? 2 : unit === "percent" ? 1 : 0;
  const units = (amount: number) => Math.round((Number(amount) || 0) / step);
  const back = (count: number) => round(count * step, decimals);
  const free = commandCategories.filter(category => category !== changed && !locked.includes(category));
  if (!free.length) return { ...base, [changed]: value };
  const target = units(TARGET[unit]);
  const held = commandCategories.filter(category => category !== changed && locked.includes(category)).reduce((sum, category) => sum + units(base[category]), 0);
  const room = Math.max(0, target - held);
  const asked = Math.max(0, units(value));
  const mine = Math.min(asked, room);
  const left = room - mine;
  const weight = free.map(category => units(base[category]));
  const weightSum = weight.reduce((a, b) => a + b, 0);
  const shares = free.map((_, i) => weightSum > 0 ? Math.floor(left * weight[i] / weightSum) : Math.floor(left / free.length));
  const biggest = weight.indexOf(Math.max(...weight));
  shares[biggest] += left - shares.reduce((a, b) => a + b, 0);
  const next = { ...base, [changed]: asked > room ? back(mine) : value } as Weights;
  free.forEach((category, i) => { next[category] = back(shares[i]); });
  return next;
}

export const evenWeights = (): Weights => ({ finance: 25, "mental-health": 25, fitness: 25, relationships: 25 });
