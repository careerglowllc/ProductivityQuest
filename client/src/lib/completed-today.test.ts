import test from "node:test";
import assert from "node:assert/strict";
import { completedToday, localDayBounds, type DoneTask } from "./completed-today";

const at = (hour: number, minute = 0, dayOffset = 0) => new Date(2026, 11, 15 + dayOffset, hour, minute);
const done = (id: number, when: Date | null, extra: Partial<DoneTask> = {}): DoneTask => ({ id, title: `Quest ${id}`, completedAt: when?.toISOString() ?? null, ...extra });
const archived = (id: number, when: Date | null, extra: Partial<DoneTask> = {}) => done(id, when, { recycledReason: "completed", ...extra });

test("the day runs midnight to midnight on the device's calendar", () => {
  const { start, end } = localDayBounds(at(21, 30));
  assert.equal(start.getTime(), at(0).getTime());
  assert.equal(end.getTime(), at(0, 0, 1).getTime());
});

test("a quest checked off late in the evening counts for today, and one from last night does not", () => {
  const now = at(22, 15);
  const items = completedToday([], [archived(1, at(21, 45)), archived(2, at(23, 59, -1)), archived(3, at(0, 5))], now);
  assert.deepEqual(items.map((t) => t.id), [1, 3], "newest first, last night's left out");
});

test("a quest checked off after midnight is not in the day that just ended", () => {
  assert.deepEqual(completedToday([], [archived(1, at(0, 10, 1))], at(23, 50)).map((t) => t.id), []);
});

test("one-time quests come from the archive and only when they were completed, not deleted", () => {
  const items = completedToday([], [archived(1, at(9)), done(2, at(10), { recycledReason: "deleted" }), done(3, at(11))], at(12));
  assert.deepEqual(items.map((t) => t.id), [1]);
});

test("a recurring quest still on the list counts once it was checked off today, and not from an earlier day", () => {
  const tasks = [done(1, at(8), { recurType: "Daily" }), done(2, at(8, 0, -1), { recurType: "Daily" }), done(3, at(9), { recurType: "⏳One-time" }), done(4, at(9), { recurType: null }), done(5, null, { recurType: "Weekly" })];
  assert.deepEqual(completedToday(tasks, [], at(12)).map((t) => t.id), [1], "one-time quests on the list were not checked off");
});

test("recurring and one-time quests are merged newest first, and nothing is listed twice", () => {
  const items = completedToday(
    [done(1, at(8), { recurType: "Daily" }), done(2, at(15), { recurType: "Weekly" })],
    [archived(3, at(11)), archived(3, at(11)), archived(1, at(8))],
    at(18),
  );
  assert.deepEqual(items.map((t) => t.id), [2, 3, 1]);
});
