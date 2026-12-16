import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { rowsThatFit } from "./fit-rows";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("rows that fit: every leading row whose bottom is inside the box, never fewer than the minimum", () => {
  const bottoms = [80, 160, 240, 320, 400, 480];
  assert.equal(rowsThatFit(bottoms, 500, 3), 6, "a tall box shows them all");
  assert.equal(rowsThatFit(bottoms, 330, 3), 4, "a row cut by the bottom edge is left out");
  assert.equal(rowsThatFit(bottoms, 400, 3), 5, "a row ending exactly at the edge fits");
  assert.equal(rowsThatFit(bottoms, 100, 3), 3, "a small box keeps the minimum, and scrolls");
  assert.equal(rowsThatFit([80, 160], 1000, 3), 2, "never more than there are");
  assert.equal(rowsThatFit([], 1000, 3), 0);
});

test("the Top priority tasks widget asks for up to 12 ranked quests and lists as many as fit its height, three at least", () => {
  const dash = read("../pages/dashboard.tsx");
  assert.ok(dash.includes("const TOP_TASKS_MAX = 12;") && dash.includes("const TOP_TASKS_MIN = 3;"));
  assert.ok(dash.includes("useTopFocus(safeTasks, tasksLoading, TOP_TASKS_MAX)") && dash.includes("].slice(0, TOP_TASKS_MAX);"), "the Smart Focus list and its fallback");
  assert.ok(dash.includes("<FitRows enabled={!isMobile} min={TOP_TASKS_MIN}") && dash.includes("<li key={task.id} data-fit-row>"));
  const fit = read("./fit-rows.tsx");
  assert.ok(fit.includes("new ResizeObserver(fit)") && fit.includes("row.hidden = i >= min"), "re-fitted on resize; a phone keeps three");
});
