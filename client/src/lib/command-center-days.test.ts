import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryCounts, categoryFor, dayEntries, entryDates } from "./command-center-days";

const e = (id: string, category: "finance" | "mental-health" | "fitness" | "relationships", date: string, updatedAt = "2026-12-16T00:00:00.000Z") => ({ id, category, date, updatedAt });
const entries = [
  e("a", "finance", "2026-10-07"), e("b", "finance", "2026-12-16"), e("c", "mental-health", "2026-12-16"),
  e("d", "fitness", "2026-12-16"), e("f", "relationships", "2026-12-16"), e("g", "finance", "2026-12-16", "2026-12-17T00:00:00.000Z"),
];

test("the log lists each date once, newest first, whatever categories have entries on it", () => {
  assert.deepEqual(entryDates(entries), ["2026-12-16", "2026-10-07"]);
  assert.deepEqual(entryDates([]), []);
});

test("a date's entries in one category come most recently changed first, and other dates and categories are left out", () => {
  assert.deepEqual(dayEntries(entries, "2026-12-16", "finance").map(x => x.id), ["g", "b"]);
  assert.deepEqual(dayEntries(entries, "2026-12-16", "fitness").map(x => x.id), ["d"]);
  assert.deepEqual(dayEntries(entries, "2026-10-07", "fitness"), []);
  assert.deepEqual(dayEntries(entries, undefined, "finance"), []);
});

test("each date counts its entries per category, in the order the tabs show", () => {
  assert.deepEqual(categoryCounts(entries, "2026-12-16"), { finance: 2, "mental-health": 1, fitness: 1, relationships: 1 });
  assert.deepEqual(categoryCounts(entries, "2026-10-07"), { finance: 1, "mental-health": 0, fitness: 0, relationships: 0 });
  assert.deepEqual(Object.keys(categoryCounts(entries, "2026-10-07")), ["finance", "mental-health", "fitness", "relationships"]);
});

test("picking a date keeps the open category when it has entries there, else moves to the first that does", () => {
  assert.equal(categoryFor(entries, "2026-12-16", "fitness"), "fitness");
  assert.equal(categoryFor(entries, "2026-10-07", "fitness"), "finance");
  assert.equal(categoryFor(entries.filter(x => x.id !== "a" && x.id !== "b" && x.id !== "g"), "2026-12-16", "finance"), "mental-health");
  assert.equal(categoryFor([], "2026-12-16", "relationships"), "relationships", "nothing on the date keeps what was open");
});
