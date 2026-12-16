import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { CommandBriefing, CommandEntry } from "@shared/command-center";
import { buildCommandCenterCSVExport, commandAllFilename, commandEntriesToCSV, commandEntryFilename, commandEntryRows } from "./command-center-csv";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// A small RFC 4180 reader so quoting and line breaks in a cell are checked end to end.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]]; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; continue; }
    if (c === '"') quoted = true; else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; } else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

const briefing: CommandBriefing = {
  northStar: "Focus", objective: "Decide well", principles: ["First", "Second"], metrics: [{ label: "Target", value: "$5k", context: "per month" }],
  businesses: [{ name: "Example", role: "Core", status: "Protect", thesis: "Keep it", pros: ["Stable"], cons: ["Slow"], actions: ["Measure", "Review"], decision: "Continue" }],
  logs: [{ title: "Example track", summary: "Why it matters.", groups: [{ heading: "Own it", items: ["Chase", "Escalate"] }, { heading: "Short", items: ["One page"] }] }],
  creativeSprint: { budget: "Small", deliverables: ["A"], concepts: ["B"], avoid: ["C"] },
  funnel: ["Visit", "Signup"], diagnostics: [{ signal: "Weak hook", interpretation: "Creative problem." }],
  delegation: { own: ["O"], delegate: ["D"], learn: ["L"], screening: ["S"] },
  capitalLadder: ["One", "Two"], compoundCycle: ["A", "B"], success: ["Done"],
};
const entry = (extra: Partial<CommandEntry> = {}): CommandEntry => ({
  id: "finance-2026-12-16", category: "finance", title: "Strategy", date: "2026-12-16", notes: "Line one\nLine two, with a \"quote\"",
  allocation: [{ name: "Focus", value: 80 }, { name: "Rest", value: 20 }], updatedAt: "2026-12-16T10:00:00.000Z", briefing, ...extra,
});

test("the CSV has a header and one row per fact, with the entry's category, date and title on every row", () => {
  const rows = parseCsv(commandEntriesToCSV([entry()]));
  assert.deepEqual(rows[0], ["Category", "Entry date", "Entry title", "Section", "Item", "Text"]);
  for (const row of rows.slice(1)) {
    assert.equal(row.length, 6);
    assert.deepEqual(row.slice(0, 3), ["Financial strategy", "2026-12-16", "Strategy"]);
  }
  const has = (section: string, item: string, text: string) => rows.some(r => r[3] === section && r[4] === item && r[5] === text);
  assert.ok(has("North star", "", "Focus") && has("Objective", "", "Decide well"));
  assert.ok(has("Planning targets", "Target", "$5k · per month"));
  assert.ok(has("Attention allocation", "Focus", "80%") && has("Attention allocation", "Rest", "20%"));
  assert.ok(has("Operating principles", "2", "Second"));
  assert.ok(has("Ventures · Example", "Status", "Protect") && has("Ventures · Example", "Pro", "Stable") && has("Ventures · Example", "Action 2", "Review") && has("Ventures · Example", "Decision", "Continue"));
  assert.ok(has("Example track", "Summary", "Why it matters.") && has("Example track", "Own it", "Escalate") && has("Example track", "Short", "One page"), "log sections, one row per item under its group");
  assert.ok(has("Creative sprint", "Budget", "Small") && has("Creative sprint", "Avoid", "C"));
  assert.ok(has("Conversion pathway", "Stage 2", "Signup") && has("Signal → response", "Weak hook", "Creative problem."));
  assert.ok(has("Founder’s responsibility matrix", "Delegate", "D") && has("Capital ladder", "Rung 2", "Two") && has("Compounding loop", "Step 1", "A") && has("Definition of success", "1", "Done"));
});

test("field notes keep their line breaks, commas and quotes inside one cell", () => {
  const notes = parseCsv(commandEntriesToCSV([entry()])).find(r => r[3] === "Private field notes")!;
  assert.equal(notes[5], "Line one\nLine two, with a \"quote\"");
});

test("an entry with no briefing, allocation or notes still appears, and sections it leaves out add no rows", () => {
  const bare = entry({ briefing: undefined, allocation: [], notes: "" });
  assert.deepEqual(commandEntryRows(bare).map(r => r[3]), ["Entry"]);
  const trimmed = commandEntryRows(entry({ briefing: { ...briefing, creativeSprint: undefined, delegation: undefined, capitalLadder: undefined, compoundCycle: undefined, success: undefined, logs: undefined } }));
  for (const section of ["Creative sprint", "Founder’s responsibility matrix", "Capital ladder", "Compounding loop", "Definition of success"]) assert.ok(!trimmed.some(r => r[3] === section), section);
});

test("a briefing without a north star or objective adds no rows for them", () => {
  const rows = commandEntryRows(entry({ briefing: { ...briefing, northStar: undefined, objective: undefined } }));
  assert.ok(!rows.some(r => r[3] === "North star" || r[3] === "Objective"));
  assert.ok(rows.some(r => r[3] === "Operating principles"), "everything else is still there");
});

test("all entries come out by category in page order, then newest first", () => {
  const rows = parseCsv(commandEntriesToCSV([
    entry({ id: "r", category: "relationships", date: "2026-12-20", briefing: undefined }),
    entry({ id: "a", category: "finance", date: "2026-10-07", briefing: undefined }),
    entry({ id: "b", category: "finance", date: "2026-12-16", briefing: undefined }),
    entry({ id: "m", category: "mental-health", date: "2026-11-01", briefing: undefined }),
  ])).slice(1).filter(r => r[3] === "Entry");
  assert.deepEqual(rows.map(r => `${r[0]} ${r[1]}`), ["Financial strategy 2026-12-16", "Financial strategy 2026-10-07", "Mental health 2026-11-01", "Relationships 2026-12-20"]);
});

test("a single entry exports only itself, with a file name that says which", () => {
  const one = entry({ id: "a", date: "2026-10-07", title: "Older" });
  const csv = commandEntriesToCSV([one]);
  assert.ok(parseCsv(csv).slice(1).every(r => r[1] === "2026-10-07" && r[2] === "Older"), "no other entry's rows");
  assert.equal(commandEntryFilename(one), "command-center-finance-2026-10-07.csv");
  assert.equal(commandAllFilename("2026-12-16"), "command-center-all-2026-12-16.csv");
});

test("the master export fetches every entry into one CSV in a Command Center folder, and fails loudly if it cannot", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response(JSON.stringify([entry(), entry({ id: "m", category: "mental-health", title: "Calm" })]), { status: 200 })) as typeof fetch;
    const exported = await buildCommandCenterCSVExport();
    assert.equal(exported.folder, "Command Center");
    assert.equal(exported.filename, "command-center.csv");
    const categories = new Set(parseCsv(exported.content).slice(1).map(r => r[0]));
    assert.deepEqual([...categories].sort(), ["Financial strategy", "Mental health"]);
    globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
    await assert.rejects(buildCommandCenterCSVExport(), /Command Center/);
  } finally { globalThis.fetch = original; }
});

test("Settings' Export All includes the Command Center", () => {
  const settings = read("../pages/settings.tsx");
  assert.ok(settings.includes('import { buildCommandCenterCSVExport } from "@/lib/command-center-csv";'));
  assert.ok(settings.slice(settings.indexOf("Promise.allSettled([")).includes("buildCommandCenterCSVExport(),"));
});
