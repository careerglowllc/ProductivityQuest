import { commandCategories, commandCategoryLabels, type CommandEntry } from "@shared/command-center";
import { dayEntries, entryDates } from "./command-center-days";

export type Span = { top: number; bottom: number };
export type PageSlice = { start: number; end: number };

/**
 * Where to cut a tall capture into pages. A section that does not fit starts a new page when the page is at least
 * half full; otherwise it is split between cards, else between lines of text, leaving a real piece of it on each page.
 * Only a single line or graphic taller than a page is ever cut through.
 */
export function pageSlices(height: number, pageHeight: number, spans: { blocks: Span[]; cards: Span[]; lines: Span[] }): PageSlice[] {
  const inside = (y: number, list: Span[]) => list.some(s => s.top < y - 0.5 && s.bottom > y + 0.5);
  // A section split across pages keeps a real piece of itself on each side, not a sliver.
  const sliver = pageHeight * 0.08;
  const fair = (y: number) => spans.blocks.every(b => !(b.top < y - 0.5 && b.bottom > y + 0.5) || (y - b.top >= sliver && b.bottom - y >= sliver));
  const edges = (lists: Span[][]) => Array.from(new Set(lists.flat().flatMap(s => [s.top, s.bottom]))).sort((a, b) => b - a);
  const tiers = [
    { fill: 0.5, at: edges([spans.blocks]), ok: (y: number) => !inside(y, spans.blocks) && !inside(y, spans.lines) },
    { fill: 0.33, at: edges([spans.cards]), ok: (y: number) => !inside(y, spans.cards) && !inside(y, spans.lines) && fair(y) },
    { fill: 0, at: edges([spans.lines]), ok: (y: number) => !inside(y, spans.lines) && fair(y) },
    { fill: 0, at: edges([spans.blocks, spans.cards, spans.lines]), ok: (y: number) => !inside(y, spans.lines) },
  ];
  const slices: PageSlice[] = [];
  let start = 0;
  while (height - start > pageHeight) {
    const limit = start + pageHeight;
    let cut = limit;
    for (const tier of tiers) {
      const found = tier.at.find(y => y <= limit && y > start + pageHeight * tier.fill && tier.ok(y));
      if (found !== undefined) { cut = found; break; }
    }
    slices.push({ start, end: cut });
    start = cut;
  }
  slices.push({ start, end: height });
  return slices;
}

export type PdfFile = { path: string; overviewDate?: string; entries: CommandEntry[] };

/** The PDFs in the export-all zip: one per category (every date, newest first) and one per log date (its Overview, then each category in tab order). */
export function pdfBundle(entries: readonly CommandEntry[]): PdfFile[] {
  const dates = entryDates(entries);
  const byCategory = commandCategories.flatMap(category => {
    const list = dates.flatMap(date => dayEntries(entries, date, category));
    return list.length ? [{ path: `Categories/${commandCategoryLabels[category]}.pdf`, entries: list }] : [];
  });
  const byDate = dates.map(date => ({ path: `Dates/${date}.pdf`, overviewDate: date, entries: commandCategories.flatMap(category => dayEntries(entries, date, category)) }));
  return [...byCategory, ...byDate];
}

export const commandEntryPdfFilename = (entry: CommandEntry) => `command-center-${entry.category}-${entry.date}.pdf`;
export const commandPdfBundleFilename = (today = new Date().toISOString().slice(0, 10)) => `command-center-pdfs-${today}.zip`;
