import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { CommandEntry } from "@shared/command-center";
import { ExportMenu } from "./export-menu";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const entry: CommandEntry = { id: "x", category: "finance", title: "Strategy", date: "2026-12-16", notes: "", allocation: [], updatedAt: "2026-12-16T00:00:00.000Z" };

test("the export button shows as a menu trigger", () => {
  const html = renderToStaticMarkup(<ExportMenu entries={[entry]} selected={entry} />);
  assert.ok(html.includes('data-testid="cc-export"') && html.includes("Export") && html.includes('aria-haspopup="menu"'));
});

test("the menu offers this page and all entries, each downloading a CSV, with this page needing an entry on screen", () => {
  const menu = read("./export-menu.tsx");
  assert.ok(menu.includes("Export this page") && menu.includes("Export all"));
  assert.ok(menu.includes("downloadCSV(commandEntryFilename(selected), commandEntriesToCSV([selected]))"), "this page: the entry on screen only");
  assert.ok(menu.includes("downloadCSV(commandAllFilename(), commandEntriesToCSV(entries))"), "all: every entry in every category");
  assert.ok(menu.includes("disabled={!selected}") && menu.includes("disabled={!entries.length}"));
});

test("the menu also offers this page as a PDF, and everything as a zip of PDFs, both drawn only when chosen", () => {
  const menu = read("./export-menu.tsx");
  assert.ok(menu.includes('data-testid="cc-export-page-pdf"') && menu.includes('data-testid="cc-export-all-pdf"'));
  assert.ok(menu.includes('(await import("./pdf-export")).exportEntryPdf(selected)') && menu.includes('(await import("./pdf-export")).exportAllPdfs(entries, overviews, progress)'), "loaded on demand");
  assert.ok(menu.includes("a PDF per category and per date, zipped") && menu.includes('title: "Could not export the PDF"'));
});

test("the Command Center puts the export beside New strategy entry at the top right, from the current entry and every entry", () => {
  const page = read("../../pages/command-center.tsx");
  const hero = page.slice(page.indexOf('<header className="cc-hero">'), page.indexOf("</header>"));
  assert.ok(hero.includes("<ExportMenu entries={entries.data ?? []} overviews={overviews.data} selected={editor ? undefined : selected} />"));
  assert.ok(hero.indexOf("<ExportMenu") < hero.indexOf("New strategy entry"));
});
