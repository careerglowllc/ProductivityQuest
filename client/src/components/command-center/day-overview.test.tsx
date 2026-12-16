import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { CommandEntry, DayOverview } from "@shared/command-center";
import { DayOverviewPanel } from "./day-overview";

const entry = (category: CommandEntry["category"], northStar: string): CommandEntry => ({
  id: category, category, title: `${category} title`, date: "2026-12-16", notes: "", allocation: [], updatedAt: "2026-12-16T12:00:00.000Z",
  briefing: { northStar, principles: [], metrics: [], businesses: [], funnel: [], diagnostics: [] },
});
const entries = [entry("mental-health", "Keep these in the forefront."), entry("fitness", "Take the weightlifting seriously."), entry("relationships", "Build a core group.")];
const overview: DayOverview = { weights: { finance: 40, "mental-health": 40, fitness: 5, relationships: 15 }, goals: { finance: "Secure the promotion." }, updatedAt: "2026-12-16T12:00:00.000Z" };
const render = (props: Partial<Parameters<typeof DayOverviewPanel>[0]> = {}) =>
  renderToStaticMarkup(<DayOverviewPanel date="2026-12-16" entries={entries} overview={overview} onSave={async () => {}} onOpen={() => {}} {...props} />);
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the Overview is a 2x2 grid with each category's main goal, in the tab order", () => {
  const html = render();
  assert.ok(html.includes("<h3 id=\"cc-overview-title\">Overview</h3>") && html.includes("December 16, 2026"));
  const cards = html.match(/class="cc-overview-card"/g) ?? [];
  assert.equal(cards.length, 4);
  const order = ["Financial strategy", "Mental health", "Physical fitness", "Relationships"].map(label => html.indexOf(`<b>${label}</b>`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "in tab order");
  for (const goal of ["Secure the promotion.", "Keep these in the forefront.", "Take the weightlifting seriously.", "Build a core group."]) assert.ok(html.includes(goal), goal);
  assert.ok(read("./command-center.css").includes(".cc-overview-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr));"), "two columns, so two rows of two");
});

test("a category with nothing logged says so, and each card opens its category", () => {
  const html = render({ entries: entries.slice(0, 1), overview: { ...overview, goals: {} } });
  assert.equal((html.match(/Nothing logged for this date\./g) ?? []).length, 3);
  assert.ok(html.includes('aria-label="Mental health: Keep these in the forefront.. Open Mental health."'));
  assert.ok(read("./day-overview.tsx").includes("onClick={() => onOpen(c.id)}"));
});

test("the priority weighting is a set of horizontal bars, biggest first, with the percentages", () => {
  const html = render();
  assert.deepEqual(Array.from(html.matchAll(/<li aria-label="([^"]+)">/g), m => m[1]), ["Financial strategy: 40%, 6h 24m of a 16-hour day", "Mental health: 40%, 6h 24m of a 16-hour day", "Relationships: 15%, 2h 24m of a 16-hour day", "Physical fitness: 5%, 48m of a 16-hour day"]);
  for (const percent of [40, 15, 5]) assert.ok(html.includes(`style="width:${percent}%;`), `a ${percent}% bar`);
  assert.ok(html.includes("<strong>40%<small>6h 24m</small></strong>") && html.includes("<strong>5%<small>48m</small></strong>") && html.includes("<small>2h 24m</small>"), "hours of a 16-hour day beside each percent");
  assert.ok(html.includes("Edit priorities and goals"));
});

test("a date with no priorities yet offers to set them, and weights must total 100% to save", () => {
  const html = render({ overview: undefined });
  assert.ok(html.includes("No priorities set for this date yet.") && html.includes("Set priorities"));
  const source = read("./day-overview.tsx");
  assert.ok(source.includes("dayOverviewInput.safeParse({ weights, goals: text })") && source.includes("must be 100%"));
});

test("the Overview button sits full width above the category tabs and opens the Overview for the date", () => {
  const page = read("../../pages/command-center.tsx");
  const button = page.indexOf('className={`cc-overview-button');
  assert.ok(button > 0 && button < page.indexOf('className="cc-categories cc-day-tabs"'), "above the tabs");
  assert.ok(page.includes("onClick={() => { setOverviewOpen(true); setEditor(null); setNotice(\"\"); }}") && page.includes("Overview<small>All four categories on"));
  assert.ok(page.includes("{overviewOpen && activeDate && !editor ? <DayOverviewPanel key={activeDate}"), "shown in place of the entry, for each date");
  assert.ok(page.includes("category === c.id && !overviewOpen"), "no tab looks selected while the Overview is open");
  assert.ok(read("./command-center.css").includes(".cc-overview-button { display:flex; align-items:center; gap:14px; width:100%;"), "all the way across");
});

test("the Command Center opens on the latest date's Overview", () => {
  const page = read("../../pages/command-center.tsx");
  assert.ok(page.includes("const [overviewOpen, setOverviewOpen] = useState(true);"), "the Overview is the first tab");
  assert.ok(page.includes("const activeDate = date && dates.includes(date) ? date : dates[0];"), "dates are newest first, so the latest one");
  assert.ok(page.includes("setOverviewOpen(false); setEditor({ entry, date: forDate })") && page.includes("setSelectedId(entry.id); setEditor(null); setBinOpen(false); setOverviewOpen(false);"), "writing or showing an entry still leaves the Overview");
});
