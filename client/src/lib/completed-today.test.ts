import test from "node:test";
import assert from "node:assert/strict";
import { RECENT_HOURS, completedRecently, fetchSinceFor, recentWindowStart, type DoneTask } from "./completed-today";

const at = (hour: number, minute = 0, dayOffset = 0) => new Date(2026, 11, 15 + dayOffset, hour, minute);
const done = (id: number, when: Date | null, extra: Partial<DoneTask> = {}): DoneTask => ({ id, title: `Quest ${id}`, completedAt: when?.toISOString() ?? null, ...extra });
const archived = (id: number, when: Date | null, extra: Partial<DoneTask> = {}) => done(id, when, { recycledReason: "completed", ...extra });

test("the window is the past 18 hours, not the calendar day", () => {
  assert.equal(RECENT_HOURS, 18);
  assert.equal(recentWindowStart(at(1, 0, 1)).getTime(), at(7, 0).getTime());
  assert.equal(recentWindowStart(at(22, 15)).getTime(), at(4, 15).getTime());
});

test("at 1 AM the previous day's completions still show, back to 18 hours ago and no further", () => {
  const now = at(1, 0, 1);
  const items = completedRecently([], [archived(1, at(21, 30)), archived(2, at(7, 30)), archived(3, at(7, 0)), archived(4, at(6, 59)), archived(5, at(0, 30, 1))], now);
  assert.deepEqual(items.map((t) => t.id), [5, 1, 2, 3], "newest first; exactly 18 hours ago is kept, a minute earlier is not");
});

test("late in the evening it looks back into the morning, and not into last night", () => {
  const items = completedRecently([], [archived(1, at(21, 45)), archived(2, at(4, 0)), archived(3, at(4, 30)), archived(4, at(23, 59, -1))], at(22, 15));
  assert.deepEqual(items.map((t) => t.id), [1, 3], "anything before 4:15 AM is more than 18 hours ago");
});

test("the server is asked from midnight of the day the window starts in, which changes only once a day and never starts late", () => {
  assert.equal(fetchSinceFor(at(1, 0, 1)).getTime(), at(0).getTime(), "1 AM on the 16th looks back into the 15th");
  assert.equal(fetchSinceFor(at(18, 0)).getTime(), at(0).getTime());
  assert.equal(fetchSinceFor(at(23, 59)).getTime(), at(0).getTime());
  assert.equal(fetchSinceFor(at(17, 59)).getTime(), at(0, 0, -1).getTime(), "the window reaches back to the 14th until 6 PM");
  for (const now of [at(0, 1), at(1, 0, 1), at(9, 30), at(17, 59), at(18, 0), at(23, 59)]) {
    assert.ok(fetchSinceFor(now).getTime() <= recentWindowStart(now).getTime(), now.toISOString());
  }
});

test("one-time quests come from the archive and only when they were completed, not deleted", () => {
  const items = completedRecently([], [archived(1, at(9)), done(2, at(10), { recycledReason: "deleted" }), done(3, at(11))], at(12));
  assert.deepEqual(items.map((t) => t.id), [1]);
});

test("a recurring quest still on the list counts once it was checked off in the window, and not from before it", () => {
  const tasks = [done(1, at(8), { recurType: "Daily" }), done(2, at(8, 0, -1), { recurType: "Daily" }), done(3, at(9), { recurType: "⏳One-time" }), done(4, at(9), { recurType: null }), done(5, null, { recurType: "Weekly" })];
  assert.deepEqual(completedRecently(tasks, [], at(12)).map((t) => t.id), [1], "one-time quests on the list were not checked off");
});

test("recurring and one-time quests are merged newest first, and nothing is listed twice", () => {
  const items = completedRecently(
    [done(1, at(8), { recurType: "Daily" }), done(2, at(15), { recurType: "Weekly" })],
    [archived(3, at(11)), archived(3, at(11)), archived(1, at(8))],
    at(18),
  );
  assert.deepEqual(items.map((t) => t.id), [2, 3, 1]);
});
