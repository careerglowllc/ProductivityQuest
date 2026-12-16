import { commandCategories, type CommandEntry } from "@shared/command-center";

type Category = CommandEntry["category"];
type Dated = Pick<CommandEntry, "date" | "category" | "updatedAt">;

/** Every date that has at least one entry, newest first. */
export function entryDates(entries: readonly Dated[]): string[] {
  return Array.from(new Set(entries.map(entry => entry.date))).sort((a, b) => b.localeCompare(a));
}

/** The entries of one category on one date, most recently changed first. */
export function dayEntries<T extends Dated>(entries: readonly T[], date: string | undefined, category: Category): T[] {
  return entries.filter(entry => entry.date === date && entry.category === category).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** How many entries each category has on a date, in the order the categories are shown. */
export function categoryCounts(entries: readonly Dated[], date: string | undefined): Record<Category, number> {
  const counts = Object.fromEntries(commandCategories.map(category => [category, 0])) as Record<Category, number>;
  for (const entry of entries) if (entry.date === date) counts[entry.category]++;
  return counts;
}

/** The category to show after picking a date: the one already open if it has entries that day, else the first that does. */
export function categoryFor(entries: readonly Dated[], date: string | undefined, preferred: Category): Category {
  const counts = categoryCounts(entries, date);
  if (counts[preferred] > 0) return preferred;
  return commandCategories.find(category => counts[category] > 0) ?? preferred;
}
