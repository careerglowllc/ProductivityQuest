import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { NUDGE_DURATION_MS, NUDGE_INTERVAL_MS, createNudgeController, nudgeDue, nudgeKey, pickReminder, readNudgeState, writeNudgeState } from "./reminder-nudge";

const HOUR = 60 * 60 * 1000;
const reminders = [{ id: 1, title: "breathe inward, not upward" }, { id: 2, title: "Good Posture" }, { id: 3, title: "Eye Break from Screen" }];
const memory = () => { const map = new Map<string, string>(); return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } }; };
// A page load: its own controller over the device's storage, a clock you move, and whether the page is in view.
function pageLoad(storage = memory(), start = Date.parse("2026-12-16T15:00:00Z")) {
  const clock = { at: start, visible: true };
  const nudge = createNudgeController({ storage, now: () => clock.at, visible: () => clock.visible, random: () => 0 });
  return { storage, clock, nudge };
}

test("the toast lasts 5 seconds and comes back every 2 hours", () => {
  assert.equal(NUDGE_DURATION_MS, 5000);
  assert.equal(NUDGE_INTERVAL_MS, 2 * HOUR);
});

test("opening the app shows one reminder as soon as the quests arrive, and only one", () => {
  const { nudge } = pageLoad();
  assert.equal(nudge.check("alex", undefined), null, "not before the quests load");
  assert.equal(nudge.check("alex", reminders)?.title, "breathe inward, not upward");
  assert.equal(nudge.check("alex", reminders), null, "never a second while one shows");
  nudge.closed();
  assert.equal(nudge.check("alex", reminders), null, "and not again right after it closes");
});

test("while the app stays open, another shows once two hours have passed without one", () => {
  const { clock, nudge } = pageLoad();
  nudge.check("alex", reminders); nudge.closed();
  clock.at += 2 * HOUR - 60_000;
  assert.equal(nudge.check("alex", reminders), null, "1h59m is not yet");
  clock.at += 60_000;
  const next = nudge.check("alex", reminders);
  assert.ok(next, "2h is");
  assert.notEqual(next!.id, 1, "and it is not the same one as last time");
  nudge.closed();
  clock.at += HOUR;
  assert.equal(nudge.check("alex", reminders), null, "the two hours start again from the last one");
});

test("every fresh open or sign-in shows one, but time away never piles up into a backlog", () => {
  const storage = memory();
  const first = pageLoad(storage);
  first.nudge.check("alex", reminders); first.nudge.closed();
  // Reopened ten hours later: one toast, then quiet for two hours, not five catch-up toasts.
  const later = pageLoad(storage, first.clock.at + 10 * HOUR);
  assert.ok(later.nudge.check("alex", reminders));
  later.nudge.closed();
  for (let minute = 1; minute <= 119; minute++) {
    later.clock.at += 60_000;
    assert.equal(later.nudge.check("alex", reminders), null, `minute ${minute}`);
  }
  // Reopened again a minute after that: a fresh open still gets its one.
  const reload = pageLoad(storage, later.clock.at + 60_000);
  assert.ok(reload.nudge.check("alex", reminders), "a fresh open always shows one");
  reload.nudge.closed();
  reload.nudge.signedOut();
  assert.ok(reload.nudge.check("alex", reminders), "so does signing in again");
});

test("a page opened in the background waits until it is in view, and nothing shows without reminders or an account", () => {
  const { clock, nudge } = pageLoad();
  clock.visible = false;
  assert.equal(nudge.check("alex", reminders), null);
  clock.visible = true;
  assert.ok(nudge.check("alex", reminders), "shown on coming into view, as the fresh open");
  const empty = pageLoad();
  assert.equal(empty.nudge.check("alex", []), null);
  assert.equal(empty.nudge.check(null, reminders), null);
});

test("each account keeps its own timer on a shared device", () => {
  const storage = memory();
  const a = pageLoad(storage);
  a.nudge.check("alex", reminders); a.nudge.closed();
  assert.equal(readNudgeState("alex", storage).lastId, 1);
  assert.deepEqual(readNudgeState("sam", storage), { lastShownAt: null, lastId: null });
  a.nudge.signedOut();
  assert.ok(a.nudge.check("sam", reminders), "another account signing in gets its own");
  assert.equal(nudgeKey("alex"), "pq-reminder-nudge:alex");
});

test("the pick is random across today's reminders, and never repeats the last one when there is a choice", () => {
  assert.equal(pickReminder([], () => 0), null);
  assert.equal(pickReminder(reminders, () => 0)?.id, 1);
  assert.equal(pickReminder(reminders, () => 0.5)?.id, 2);
  assert.equal(pickReminder(reminders, () => 0.9999)?.id, 3);
  assert.equal(pickReminder(reminders, () => 1)?.id, 3, "a random of exactly 1 stays in range");
  for (const r of [0, 0.3, 0.6, 0.99]) assert.notEqual(pickReminder(reminders, () => r, 2)?.id, 2);
  assert.equal(pickReminder([reminders[0]], () => 0, 1)?.id, 1, "with only one, it is that one");
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) seen.add(pickReminder(reminders)!.id);
  assert.deepEqual([...seen].sort(), [1, 2, 3], "every reminder gets picked");
});

test("the saved time survives bad storage", () => {
  const storage = memory();
  storage.setItem(nudgeKey("alex"), "{not json");
  assert.deepEqual(readNudgeState("alex", storage), { lastShownAt: null, lastId: null });
  writeNudgeState("alex", 123, 4, storage);
  assert.deepEqual(readNudgeState("alex", storage), { lastShownAt: 123, lastId: 4 });
  writeNudgeState("alex", 1, 1, { setItem: () => { throw new Error("full"); } });
  assert.equal(nudgeDue({ freshOpen: false, lastShownAt: null, now: 0, visible: true }), true, "never shown counts as due");
  assert.equal(nudgeDue({ freshOpen: true, lastShownAt: Date.now(), now: Date.now(), visible: false }), false);
});

test("the app mounts one nudge, checks every minute and on coming back into view, and closes it after 5 seconds", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  assert.equal((app.match(/<ReminderNudge \/>/g) ?? []).length, 1);
  const hook = readFileSync(new URL("../hooks/use-reminder-nudge.ts", import.meta.url), "utf8");
  assert.ok(hook.includes("window.setInterval(check, 60_000)") && hook.includes('document.addEventListener("visibilitychange", onVisible)'));
  assert.ok(hook.includes("window.setTimeout(dismiss, NUDGE_DURATION_MS)"));
  assert.ok(hook.includes("controller.signedOut()"), "signing out makes the next sign-in fresh");
  const component = readFileSync(new URL("../components/reminder-nudge.tsx", import.meta.url), "utf8");
  assert.ok(component.includes("remindersForToday(tasks, new Date())"), "picked from today's reminders, the same list the dashboard shows");
});
