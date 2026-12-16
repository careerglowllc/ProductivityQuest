import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("./journal-daily-gews.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/command-center/command-center.css", import.meta.url), "utf8");

test("Daily GLEW uses the Command Center layout: a date log on the left, category tabs, and a panel per category", () => {
  assert.ok(page.includes('<div className="command-center cc-glew">') && page.includes('<div className="cc-workspace">') && page.includes('<aside className="cc-log">'));
  assert.ok(page.includes("All dates") && page.includes("onClick={() => setPickedDate(e.date)}"), "pick a date, or every date, in the log");
  assert.ok(page.includes('aria-label="Filter reflections by category"') && page.includes("setFilterCat(active ? \"all\" : cat)"), "the four categories filter what is shown");
  assert.ok(["Lessons", "Gratitudes", "Wins", "Exciteds"].every(label => page.includes(`label: "${label}"`)));
  assert.ok(page.includes('className="cc-panel cc-glew-group"') && page.includes("cc-sticky-head"));
  assert.ok(!page.includes("JournalShell") && !page.includes("JournalHero"), "no longer the editorial journal layout");
});

test("the composer is unchanged in what it does: type it out, choose the category, Enter or Add reflection", () => {
  assert.ok(page.includes("{/* Composer") && page.includes("<GlewCategoryPicker value={composerCategory} onChange={setComposerCategory}"));
  assert.ok(page.includes("if (e.key === \"Enter\" && !e.shiftKey) { e.preventDefault(); addReflection(); }") && page.includes("Add reflection"));
  assert.ok(page.includes("CATEGORY_META[composerCategory].prompt"), "the prompt follows the chosen category, starting with What went well today?");
  assert.ok(page.includes('const STORAGE_KEY = "journal-daily-gews-v1";'), "same saved data, so nothing is lost or moved");
  assert.ok(page.includes("setPickedDate(today);"), "a new reflection shows on today");
});

test("each reflection can still be edited, recategorized or deleted in place, with undo, and the day's dialog and CSV export remain", () => {
  for (const text of ["saveInlineEdit(date, cat, idx)", "recategorizeLine(date, cat, idx, newCat)", "deleteLine(date, cat, idx)", "openEdit(viewEntry)", "setConfirmDeleteDate(viewEntry.date)", "export function buildDailyGlewCSVExport"]) {
    assert.ok(page.includes(text), text);
  }
  assert.ok(page.includes("lastUndo?.undo()") && page.includes("lastRedo?.redo()"));
});

test("the journal palette follows the Command Center's, on the page and in its dialogs and menus", () => {
  assert.ok(css.includes(".cc-glew, .cc-dialog {") && css.includes("--jrnl-paper: var(--cc-panel)"));
  assert.ok(page.includes('className="cc-dialog bg-[var(--jrnl-paper)]') && page.includes('className="cc-dialog cc-glew-menu'));
});
