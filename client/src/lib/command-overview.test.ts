import assert from "node:assert/strict";
import { test } from "node:test";
import type { CommandEntry } from "@shared/command-center";
import { dayGoals, entryGoal, evenWeights, priorityBars, shorten, totalWeights } from "./command-overview";

const entry = (category: CommandEntry["category"], extra: Partial<CommandEntry> = {}, date = "2026-12-16"): CommandEntry => ({
  id: `${category}-${date}`, category, title: `${category} title`, date, notes: "", allocation: [], updatedAt: "2026-12-16T12:00:00.000Z", ...extra,
});
const withMission = (northStar?: string, objective?: string) => ({ briefing: { northStar, objective, principles: [], metrics: [], businesses: [], funnel: [], diagnostics: [] } });

test("an entry's main goal is its mission, else its objective, else its title", () => {
  assert.equal(entryGoal(entry("fitness", withMission("Lift seriously.", "Why"))), "Lift seriously.");
  assert.equal(entryGoal(entry("fitness", withMission(undefined, "Be consistent."))), "Be consistent.");
  assert.equal(entryGoal(entry("fitness", withMission("  ", ""))), "fitness title");
  assert.equal(entryGoal(entry("fitness")), "fitness title");
});

test("long goals are cut at a word to stay concise, short ones are left alone", () => {
  assert.equal(shorten("Short and sweet."), "Short and sweet.");
  const long = "Focus hard on building a core group of people in the new city but let it be a slow burn over three to six months the way people casually get to know each other over time";
  const cut = shorten(long, 80);
  assert.ok(cut.endsWith("…") && cut.length <= 81 && !cut.slice(0, -1).endsWith(" "), cut);
  assert.ok(long.startsWith(cut.slice(0, -1)), "a cut, not a rewrite");
  assert.equal(shorten("a  b\n c"), "a b c", "whitespace is tidied");
});

test("each category's goal for a date comes from the overview's wording, else that day's newest entry, else nothing", () => {
  const entries = [
    entry("mental-health", withMission("Keep these forward.")),
    entry("finance", withMission("Old goal"), "2026-10-07"),
    entry("fitness", { ...withMission("Older"), updatedAt: "2026-12-16T08:00:00.000Z", id: "f1" }),
    entry("fitness", { ...withMission("Newest"), updatedAt: "2026-12-16T18:00:00.000Z", id: "f2" }),
  ];
  const goals = dayGoals(entries, "2026-12-16", { goals: { finance: "  Secure the promotion  ", fitness: "" } });
  assert.deepEqual(goals.finance, { text: "Secure the promotion", fromOverview: true }, "wording from the overview wins, even with no entry that day");
  assert.deepEqual(goals["mental-health"], { text: "Keep these forward.", fromOverview: false });
  assert.deepEqual(goals.fitness, { text: "Newest", fromOverview: false }, "a blank override falls back to the newest entry");
  assert.equal(goals.relationships, null, "nothing logged");
  assert.deepEqual(Object.keys(goals), ["finance", "mental-health", "fitness", "relationships"]);
  assert.equal(dayGoals(entries, "2026-10-07").finance?.text, "Old goal", "dates do not mix");
});

test("the priority bars list every category, biggest first, and ties keep the tab order", () => {
  const bars = priorityBars({ finance: 40, "mental-health": 40, fitness: 5, relationships: 15 });
  assert.deepEqual(bars, [
    { category: "finance", percent: 40 }, { category: "mental-health", percent: 40 },
    { category: "relationships", percent: 15 }, { category: "fitness", percent: 5 },
  ]);
  assert.equal(totalWeights({ finance: 40, "mental-health": 40, fitness: 5, relationships: 15 }), 100);
  assert.equal(totalWeights(evenWeights()), 100);
  assert.deepEqual(priorityBars(evenWeights()).map(b => b.category), ["finance", "mental-health", "fitness", "relationships"]);
});
