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

test("the Overview adds a 24-hour donut: the 16 waking hours by priority plus 8 hours of sleep in a faded grey, with a legend", () => {
  const html = renderToStaticMarkup(<DayOverviewPanel date="2026-12-16" entries={[]} overview={overview} onSave={async () => {}} onOpen={() => {}} />);
  assert.ok(html.includes('data-widget="bars"') && html.includes('data-widget="donut"'), "both charts are widgets");
  assert.ok(html.indexOf('data-widget="bars"') < html.indexOf('data-widget="donut"'), "bars first by default");
  assert.ok(html.includes("24-hour day. Financial strategy: 6h 24m, 26.7% of the day;") && html.includes("Sleep: 8h, 33.3% of the day"));
  const legend = html.slice(html.indexOf('aria-label="24-hour day legend"'));
  assert.ok(legend.includes("Sleep") && legend.includes("<strong>8h</strong><small>33.3%</small>") && legend.includes('<li class="sleep">'));
  const css = read("./command-center.css");
  assert.ok(css.includes("--cc-sleep: #c9cdc9") && css.includes(".cc-day-legend li.sleep { opacity:.6; }"), "sleep is a dull grey that does not catch the eye");
});

test("each chart folds, moves by arrows or drag, and the arrangement saves to the account, not to a date", () => {
  const folded = renderToStaticMarkup(<DayOverviewPanel date="2026-12-16" entries={[]} overview={overview} onSave={async () => {}} onOpen={() => {}} layout={{ order: ["donut", "bars"], collapsed: ["bars"] }} onLayoutChange={() => {}} />);
  assert.ok(folded.indexOf('data-widget="donut"') < folded.indexOf('data-widget="bars"'), "the saved order is applied");
  assert.match(folded, /data-widget="bars"/);
  assert.ok(folded.includes('aria-label="Expand Priority weighting"') && folded.includes('aria-label="Collapse 24-hour day"') && !folded.includes("cc-priority-bars"), "a folded chart keeps only its heading");
  assert.ok(folded.includes('aria-label="Move 24-hour day up"') && folded.includes("disabled=\"\"") && folded.includes('aria-label="Drag to move Priority weighting"'));
  const hook = read("./use-overview-layout.ts");
  assert.ok(hook.includes('apiRequest("POST", "/api/widget-preferences", { ccOverview: layout }, { keepalive: true })'));
  const routes = readFileSync(new URL("../../../../server/routes.ts", import.meta.url), "utf8");
  assert.ok(routes.includes("!overviewLayoutInput.safeParse(ccOverview).success") && routes.includes("...(ccOverview !== undefined && { ccOverview })"));
  const page = read("../../pages/command-center.tsx");
  assert.ok(page.includes("layout={overviewLayout.layout} onLayoutChange={overviewLayout.save}"));
});

test("priorities can be entered as a percent, hours or minutes of the 16 waking hours, and come out as exact percents", async () => {
  const { weightsFromUnit, weightsInUnit } = await import("@/lib/command-overview");
  const weights = { finance: 40, "mental-health": 40, fitness: 5, relationships: 15 };
  assert.deepEqual(weightsInUnit(weights, "hours"), { finance: 6.4, "mental-health": 6.4, fitness: 0.8, relationships: 2.4 });
  assert.deepEqual(weightsInUnit(weights, "minutes"), { finance: 384, "mental-health": 384, fitness: 48, relationships: 144 });
  assert.deepEqual(weightsFromUnit({ finance: 6.4, "mental-health": 6.4, fitness: 0.8, relationships: 2.4 }, "hours"), weights);
  assert.deepEqual(weightsFromUnit({ finance: 384, "mental-health": 384, fitness: 48, relationships: 144 }, "minutes"), weights);
  const awkward = weightsFromUnit({ finance: 5, "mental-health": 5, fitness: 3, relationships: 3 }, "hours");
  assert.equal(Math.round(Object.values(awkward).reduce((a, b) => a + b, 0) * 100) / 100, 100, "16 hours always makes 100%, with the rounding gap on the biggest");
  const short = weightsFromUnit({ finance: 4, "mental-health": 4, fitness: 2, relationships: 2 }, "hours");
  assert.equal(Object.values(short).reduce((a, b) => a + b, 0), 75, "12 hours is 75%, which the 100% check still turns down");
  assert.deepEqual(weightsFromUnit(weights, "percent"), weights);
});

test("the edit form has a Percent / Hours / Minutes switch, shows each amount's equivalent, and says how much time is left", () => {
  const html = renderToStaticMarkup(<DayOverviewPanel date="2026-12-16" entries={[]} overview={overview} onSave={async () => {}} onOpen={() => {}} />);
  assert.ok(!html.includes("cc-unit-switch"), "only while editing");
  const source = read("./day-overview.tsx");
  assert.ok(source.includes('aria-label="Enter priorities as"') && source.includes('[["percent", "Percent"], ["hours", "Hours"], ["minutes", "Minutes"]]'));
  assert.ok(source.includes("const weights = weightsFromUnit(amounts, unit);") && source.includes("dayOverviewInput.safeParse({ weights, goals: text })"), "saved as percents whatever was typed");
  assert.ok(source.includes(`percent: "any", hours: "any", minutes: "any"`), "any amount, not just whole steps, so the browser never blocks a save");
  assert.ok(source.includes("left`") && source.includes("over`") && source.includes("must be ${WORKING_HOURS_PER_DAY}h"));
});

test("changing one amount spreads the rest over the unlocked others, in proportion, so the day always adds up", async () => {
  const { rebalanceAmounts } = await import("@/lib/command-overview");
  const sum = (w: Record<string, number>) => Math.round(Object.values(w).reduce((a, b) => a + b, 0) * 100) / 100;
  const base = { finance: 384, "mental-health": 384, fitness: 48, relationships: 144 };
  const more = rebalanceAmounts(base, "finance", 480, [], "minutes");
  assert.equal(more.finance, 480);
  assert.equal(sum(more), 960, "16 hours exactly, with every minute whole");
  assert.ok(more["mental-health"] < 384 && more.fitness < 48 && more.relationships < 144, "the others gave up time");
  assert.ok(Object.values(more).every(Number.isInteger));
  assert.deepEqual(rebalanceAmounts(base, "finance", 384, [], "minutes"), base, "no change, no drift");

  const held = rebalanceAmounts(base, "finance", 400, ["fitness"], "minutes");
  assert.equal(held.fitness, 48, "a locked row keeps its minutes");
  assert.equal(sum(held), 960);
  assert.ok(held["mental-health"] < 384 && held.relationships < 144);

  const capped = rebalanceAmounts(base, "finance", 5000, ["fitness"], "minutes");
  assert.equal(capped.finance, 912, "held to what the locked row leaves: 960 - 48");
  assert.deepEqual([capped["mental-health"], capped.relationships], [0, 0]);

  const alone = rebalanceAmounts(base, "finance", 500, ["mental-health", "fitness", "relationships"], "minutes");
  assert.deepEqual(alone, { ...base, finance: 500 }, "with everything else locked, only it changes (and the total shows the gap)");

  const hours = rebalanceAmounts({ finance: 6.4, "mental-health": 6.4, fitness: 0.8, relationships: 2.4 }, "fitness", 1, [], "hours");
  assert.equal(sum(hours), 16);
  const percent = rebalanceAmounts({ finance: 40, "mental-health": 40, fitness: 5, relationships: 15 }, "finance", 33, [], "percent");
  assert.equal(sum(percent), 100);
  const fromZero = rebalanceAmounts({ finance: 100, "mental-health": 0, fitness: 0, relationships: 0 }, "finance", 40, [], "percent");
  assert.deepEqual([fromZero["mental-health"], fromZero.fitness, fromZero.relationships], [20, 20, 20].map((n, i) => [20, 20, 20][i]), "others at zero share it evenly");
});

test("each row has a lock, and typing digit by digit rebalances from the amounts as they were when the box got focus", () => {
  const source = read("./day-overview.tsx");
  assert.ok(source.includes("onFocus={() => { focusBase.current = amounts; }}") && source.includes("rebalanceAmounts(focusBase.current ?? amounts, c.id,"));
  assert.ok(source.includes("aria-pressed={locked.includes(c.id)}") && source.includes("`${locked.includes(c.id) ? \"Unlock\" : \"Lock\"} ${c.label}`"));
  assert.ok(source.includes("setLocked([])"), "a new edit starts with nothing locked");
});

test("the donut has a Week view: seven days of 24 hours, 168 in all, 56 of them sleep", async () => {
  const { periodBreakdown, weekDates } = await import("@/lib/command-overview");
  const w = { finance: 40, "mental-health": 40, fitness: 5, relationships: 15 };
  const week = periodBreakdown(Array.from({ length: 7 }, () => w));
  const sum = week.reduce((total, s) => total + s.hours, 0);
  assert.equal(Math.round(sum * 100) / 100, 168);
  assert.deepEqual(week.map(s => [s.key, Math.round(s.hours * 100) / 100]), [["finance", 44.8], ["mental-health", 44.8], ["relationships", 16.8], ["fitness", 5.6], ["sleep", 56]]);
  assert.equal(week[0].percentOfDay, 26.7, "the same shares as one day when every day is the same");
  const mixed = periodBreakdown([w, { finance: 0, "mental-health": 0, fitness: 100, relationships: 0 }]);
  assert.equal(mixed.find(s => s.key === "fitness")!.hours, 0.8 + 16, "different days add up");
  assert.deepEqual(weekDates("2026-12-16"), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"], "Monday to Sunday");
  assert.equal(weekDates("2026-12-20")[0], "2026-12-14", "a Sunday belongs to the week before it");
  assert.equal(weekDates("2026-12-28")[0], "2026-12-28");
  const html = renderToStaticMarkup(<DayOverviewPanel date="2026-12-16" entries={[]} overview={overview} onSave={async () => {}} onOpen={() => {}} />);
  assert.ok(html.includes('aria-label="Show the donut for"') && html.includes("Day · 24h") && html.includes("Week · 168h"));
  assert.ok(html.includes('aria-label="24-hour day legend"'), "opens on the day");
  const source = read("./day-overview.tsx");
  assert.ok(source.includes("weekWeights={weekDates(date).map(d => d === date ? overview.weights : overviews?.[d]?.weights ?? overview.weights)}"), "other days use their own priorities, else this day's");
  assert.ok(read("../../pages/command-center.tsx").includes("overviews={overviews.data}"));
});
