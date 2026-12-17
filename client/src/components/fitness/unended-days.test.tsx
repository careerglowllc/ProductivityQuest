import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { newDraft } from "@shared/fitness-session";
import { normalizeMeal, normalizeWorkout } from "@shared/fitness-log";
import { UnendedDays } from "./unended-days";

const when = new Date(2026, 9, 20, 14, 26);
const push = normalizeWorkout({ date: "2026-10-20", exercises: [{ name: "Barbell Shoulder Press", workoutType: "Push", kind: "weight", sets: [{ weight: 25, reps: 6 }] }] }, "2026-10-20");
const render = (props: Parameters<typeof UnendedDays>[0]) => renderToStaticMarkup(createElement(UnendedDays, props));
const noop = () => {};

test("an earlier workout that was never ended says so, shows what is in it, and offers Mark complete and Discard", () => {
  const html = render({ kind: "workout", days: [newDraft("lift-1", when, "x", push)], onComplete: noop, onDiscard: noop });
  assert.match(html, /You didn&#x27;t end your Oct 20 workout\./);
  assert.match(html, /Barbell Shoulder Press · 1 set/);
  assert.match(html, /Today&#x27;s workout starts fresh\./);
  assert.match(html, /<\/svg> Mark Oct 20 complete<\/button>/);
  assert.match(html, /<\/svg> Discard Oct 20<\/button>/);
  assert.doesNotMatch(html, /data-testid="unended-complete" disabled/);
});

test("nothing is shown when no earlier day is open; an empty day can only be discarded; food days and saved days opened again say so", () => {
  assert.equal(render({ kind: "workout", days: [], onComplete: noop, onDiscard: noop }), "");
  const empty = normalizeWorkout({ date: "2026-10-20", exercises: [{ name: "Seated Row" }] }, "2026-10-20", { keepEmpty: true });
  assert.match(render({ kind: "workout", days: [newDraft("lift-2", when, "x", empty)], onComplete: noop, onDiscard: noop }), /data-testid="unended-complete" disabled=""/);
  const food = normalizeMeal({ date: "2026-10-15", items: [{ name: "protein shake", calories: 650, protein: 40, carbs: 60, fat: 25 }] }, "2026-10-15");
  const meal = render({ kind: "meal", days: [newDraft("meal-1", when, "x", food)], onComplete: noop, onDiscard: noop });
  assert.match(meal, /You didn&#x27;t end your Oct 15 food log\./);
  assert.match(meal, /protein shake/);
  const reopened = render({ kind: "workout", days: [newDraft("lift-3", when, null, push, true)], onComplete: noop, onDiscard: noop });
  assert.match(reopened, /Your changes to the Oct 20 workout were never saved\./);
  assert.match(reopened, /Save Oct 20 changes<\/button>/);
  assert.match(reopened, /Discard changes<\/button>/);
});

test("the open-day hook moves an earlier day out of the way on load, after every sync and when the log changes, and marks a closed day", () => {
  const hook = readFileSync(new URL("../../hooks/use-open-days.ts", import.meta.url), "utf8");
  assert.ok(hook.includes("useState<OpenDays<T>>(() => settle(store.loadOpen()))"), "on load");
  assert.ok(hook.includes("subscribeUserDataRefresh(() => apply(settle(draftAfterRefresh(current.current.open, store.loadOpen()))))"), "after every sync");
  assert.ok(hook.includes("useEffect(() => { apply(settle(current.current.open)); }, [doneKey]);"), "when the log changes");
  assert.ok(hook.includes("if (next === null && previous) store.saveMarks(closeMark(store.loadMarks(), previous));"), "ending or discarding today's day marks it too");
});
