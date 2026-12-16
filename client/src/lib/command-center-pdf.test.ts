import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { CommandEntry } from "@shared/command-center";
import { commandEntryPdfFilename, commandPdfBundleFilename, pageSlices, pdfBundle } from "./command-center-pdf";

const entry = (id: string, category: CommandEntry["category"], date: string, updatedAt = "2026-12-16T00:00:00.000Z"): CommandEntry => ({ id, category, title: id, date, notes: "", allocation: [], updatedAt });
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("export all makes a PDF per category and a PDF per log date", () => {
  const all = [entry("f1", "finance", "2026-12-10"), entry("f2", "finance", "2026-12-16"), entry("m1", "mental-health", "2026-12-16"), entry("r1", "relationships", "2026-12-10")];
  const files = pdfBundle(all);
  assert.deepEqual(files.map(f => f.path), [
    "Categories/Financial strategy.pdf", "Categories/Mental health.pdf", "Categories/Relationships.pdf", "Dates/2026-12-16.pdf", "Dates/2026-12-10.pdf",
  ], "categories without entries are left out; dates newest first");
  assert.deepEqual(files[0].entries.map(e => e.id), ["f2", "f1"], "a category's PDF runs newest date first");
  assert.deepEqual(files[3].entries.map(e => e.id), ["f2", "m1"], "a date's PDF holds its categories in tab order");
  assert.equal(files[3].overviewDate, "2026-12-16", "a date's PDF opens with its Overview");
  assert.ok(!files[0].overviewDate);
});

test("filenames name the category and date, and the zip the day", () => {
  assert.equal(commandEntryPdfFilename(entry("x", "fitness", "2026-12-16")), "command-center-fitness-2026-12-16.pdf");
  assert.equal(commandPdfBundleFilename("2026-12-16"), "command-center-pdfs-2026-12-16.zip");
});

const span = (top: number, bottom: number) => ({ top, bottom });
test("a short capture is one page", () => {
  assert.deepEqual(pageSlices(500, 1000, { blocks: [span(0, 500)], cards: [], lines: [] }), [{ start: 0, end: 500 }]);
});

test("pages are cut between sections when the page is at least half full, never through a line", () => {
  const blocks = [span(0, 600), span(612, 1200), span(1212, 1700)];
  const lines = [span(0, 20), span(700, 720), span(1190, 1210)];
  const slices = pageSlices(1700, 1000, { blocks, cards: [], lines });
  assert.deepEqual(slices[0], { start: 0, end: 612 }, "the second section would not fit, so it starts the next page");
  assert.equal(slices.at(-1)!.end, 1700);
  for (const { end } of slices.slice(0, -1)) assert.ok(!lines.some(l => l.top < end && l.bottom > end), `cut at ${end} misses every line`);
});

test("a section taller than a page is split between its lines, leaving a real piece on both sides", () => {
  const lines = Array.from({ length: 80 }, (_, i) => span(i * 30 + 10, i * 30 + 26));
  const slices = pageSlices(2400, 1000, { blocks: [span(0, 2400)], cards: [], lines });
  assert.ok(slices.length >= 3);
  for (const { start, end } of slices.slice(0, -1)) {
    assert.ok(end - start <= 1000 && end - start > 800, "pages are well filled");
    assert.ok(!lines.some(l => l.top < end - 0.5 && l.bottom > end + 0.5), "no line is cut");
  }
  assert.equal(slices[0].start, 0);
  slices.slice(1).forEach((s, i) => assert.equal(s.start, slices[i].end, "no gap or overlap between pages"));
});

test("a graphic taller than a page is the only thing cut through, and the pages still reach the end", () => {
  const slices = pageSlices(2500, 1000, { blocks: [span(0, 2500)], cards: [], lines: [span(0, 2500)] });
  assert.deepEqual(slices, [{ start: 0, end: 1000 }, { start: 1000, end: 2000 }, { start: 2000, end: 2500 }]);
});

test("the PDF draws each entry's own board, every section open and in its saved order, with nothing moving", () => {
  const pdf = read("../components/command-center/pdf-export.tsx");
  assert.ok(pdf.includes("<EntryBoard entry={{ ...entry, collapsed: [] }} onEdit={() => {}} />"), "nothing folded; the entry's layout is kept");
  assert.ok(pdf.includes("<StillContext.Provider value={true}>") && pdf.includes('querySelectorAll("details")'), "no animation, and action sequences open");
  assert.ok(pdf.includes("await document.fonts.ready"), "fonts are in before drawing");
  assert.ok(pdf.includes("DayOverviewPanel") && pdf.includes("zip.file(file.path"), "each date's PDF opens with its Overview, all of it zipped");
  const still = read("../components/command-center/still.ts");
  assert.ok(still.includes("useContext(StillContext) || !!reduced"));
  const visuals = read("../components/command-center/briefing-visuals.tsx");
  assert.ok(!visuals.includes("useReducedMotion()"), "every visual reads the still mode too");
  const css = read("../components/command-center/command-center.css");
  assert.ok(css.includes(".cc-pdf .cc-jump, .cc-pdf .cc-board-bar, .cc-pdf .cc-block-tools"), "the controls are not in the PDF");
});
