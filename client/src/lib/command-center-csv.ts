import { rowsToCSV, type CSVExport } from "@/lib/csv-export";
import { commandCategories, commandCategoryLabels, type CommandEntry } from "@shared/command-center";

const HEADERS = ["Category", "Entry date", "Entry title", "Section", "Item", "Text"];

// One entry as flat rows, in the order the page shows it, so a spreadsheet reads like the debrief.
export function commandEntryRows(entry: CommandEntry): string[][] {
  const category = commandCategoryLabels[entry.category] ?? entry.category;
  const rows: string[][] = [];
  const add = (section: string, item: string, text: string) => rows.push([category, entry.date, entry.title, section, item, text]);
  add("Entry", "Last updated", entry.updatedAt);
  const b = entry.briefing;
  if (b) {
    if (b.northStar) add("North star", "", b.northStar);
    if (b.objective) add("Objective", "", b.objective);
    b.metrics.forEach(m => add("Planning targets", m.label, [m.value, m.context].filter(Boolean).join(" · ")));
  }
  entry.allocation.forEach(a => add("Attention allocation", a.name, `${a.value}%`));
  if (b) {
    b.principles.forEach((text, i) => add("Operating principles", String(i + 1), text));
    for (const v of b.businesses) {
      const section = `Ventures · ${v.name}`;
      add(section, "Role", v.role); add(section, "Status", v.status); add(section, "Thesis", v.thesis);
      v.pros.forEach(text => add(section, "Pro", text)); v.cons.forEach(text => add(section, "Con", text));
      v.actions.forEach((text, i) => add(section, `Action ${i + 1}`, text)); add(section, "Decision", v.decision);
    }
    for (const log of b.logs ?? []) {
      add(log.title, "Summary", log.summary);
      log.groups.forEach(group => group.items.forEach(text => add(log.title, group.heading, text)));
    }
    if (b.creativeSprint) {
      const s = b.creativeSprint;
      add("Creative sprint", "Budget", s.budget);
      s.deliverables.forEach(text => add("Creative sprint", "Deliverable", text));
      s.concepts.forEach(text => add("Creative sprint", "Concept", text));
      s.avoid.forEach(text => add("Creative sprint", "Avoid", text));
    }
    b.funnel.forEach((text, i) => add("Conversion pathway", `Stage ${i + 1}`, text));
    b.diagnostics.forEach(d => add("Signal → response", d.signal, d.interpretation));
    if (b.delegation) {
      const d = b.delegation;
      d.own.forEach(text => add("Founder’s responsibility matrix", "Own", text));
      d.delegate.forEach(text => add("Founder’s responsibility matrix", "Delegate", text));
      d.learn.forEach(text => add("Founder’s responsibility matrix", "Learn", text));
      d.screening.forEach(text => add("Founder’s responsibility matrix", "Screening", text));
    }
    b.capitalLadder?.forEach((text, i) => add("Capital ladder", `Rung ${i + 1}`, text));
    b.compoundCycle?.forEach((text, i) => add("Compounding loop", `Step ${i + 1}`, text));
    b.success?.forEach((text, i) => add("Definition of success", String(i + 1), text));
  }
  if (entry.notes) add("Private field notes", "", entry.notes);
  return rows;
}

// Categories in their page order, then newest entry first, like the strategy log.
export function commandEntriesToCSV(entries: readonly CommandEntry[]): string {
  const ordered = [...entries].sort((a, b) =>
    commandCategories.indexOf(a.category) - commandCategories.indexOf(b.category) || b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
  return rowsToCSV(HEADERS, ordered.flatMap(commandEntryRows));
}

export const commandEntryFilename = (entry: CommandEntry) => `command-center-${entry.category}-${entry.date}.csv`;
export const commandAllFilename = (today = new Date().toISOString().slice(0, 10)) => `command-center-all-${today}.csv`;

// Fetches its own data so the Settings "Export All" zip can include the Command Center without the page being mounted.
export async function buildCommandCenterCSVExport(): Promise<CSVExport> {
  const response = await fetch("/api/command-center", { credentials: "include" });
  if (!response.ok) throw new Error("Could not load your Command Center entries");
  const entries: CommandEntry[] = await response.json();
  return { folder: "Command Center", filename: "command-center.csv", content: commandEntriesToCSV(entries) };
}
