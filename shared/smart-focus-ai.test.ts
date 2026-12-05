import { test } from "node:test";
import assert from "node:assert/strict";
import { rankFocus, eligibleFocus, protectedFocus, emptyFocusMemory, focusSignals, focusWorkload, isRoutine, DEFAULT_FOCUS_TUNING, focusStances, focusActionLabel, workFilterStep, workFilterOf, isWeekendDay, APPLE_WEEKDAY_PROFILE, focusOrderShifts, focusGroup, focusBaselineScore, type FocusAction, type FocusQuest, type FocusMemory } from "./smart-focus-ai";
const day = "2026-10-12", tomorrow = "2026-10-13";
const task = (id: number, extra: Partial<FocusQuest> = {}): FocusQuest => ({ id, title: `Task ${id}`, ...extra });
test("all urgent and start-today tasks survive the cap and hostile AI advice", () => {
  const quests = Array.from({ length: 15 }, (_, i) => task(i + 1, { dueDate: day }));
  quests.push(task(30, { startDate: day }), task(31, { importance: "Pareto" }));
  const memory = emptyFocusMemory(); memory.dismissals.push({ taskId: 1, taskTitle: "Task", day });
  const result = rankFocus(quests, day, memory, quests.map(q => ({ taskId: q.id, include: false, score: -100, reason: "Exclude all" })));
  assert.equal(result.protectedCount, 16); assert.equal(result.ids.length, 16);
  assert.ok(result.ids.includes(1)); assert.ok(result.ids.includes(30)); assert.ok(!result.ids.includes(31));
});
test("future starts, reminders, completed and recycled tasks cannot be added by AI", () => {
  const quests = [task(1, { startDate: tomorrow, dueDate: tomorrow, importance: "Pareto" }), task(2, { questType: "reminder", dueDate: day }),
    task(3, { completed: true, dueDate: day }), task(4, { recycled: true, dueDate: day }), task(5, { importance: "High", dueDate: tomorrow })];
  const advice = quests.map(q => ({ taskId: q.id, include: true, score: 100, reason: "Include" }));
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), advice).ids, [5]);
  assert.equal(eligibleFocus(task(6, { startDate: "2026-10-20", dueDate: day }), day), true);
});
test("AI can include work due tomorrow; dismissal is temporary and undoable", () => {
  const memory = emptyFocusMemory(), quests = [task(1, { dueDate: tomorrow })];
  const advice = [{ taskId: 1, include: true, score: 80, reason: "User explained its importance." }];
  const result = rankFocus(quests, day, memory, advice);
  assert.deepEqual(result.ids, [1]);
  assert.equal(result.reasons[1], "User explained its importance.");
  memory.dismissals.push({ taskId: 1, taskTitle: "Task", day });
  assert.deepEqual(rankFocus(quests, day, memory, advice).ids, []);
  assert.deepEqual(rankFocus(quests, day, memory).ids, [], "dismissed work stays out without the AI too");
  assert.deepEqual(rankFocus(quests, "2026-10-13", memory, advice).ids, [1]);
});
test("implicit evidence counts distinct days, expires, never hides a task permanently", () => {
  const memory = emptyFocusMemory(); memory.enabled = true;
  memory.dismissals = ["2026-10-08", "2026-10-08", "2026-10-09", "2026-10-10", "2026-08-01"]
    .map(day => ({ taskId: 1, taskTitle: "Task", day }));
  assert.equal(focusSignals(memory, day)[0].days, 3);
  const result = rankFocus([task(1, { importance: "High", dueDate: tomorrow }), task(2, { importance: "High", dueDate: tomorrow })], day, memory);
  assert.deepEqual(result.ids, [2, 1]);
  assert.match(result.reasons[1], /3 distinct days/);
  assert.equal(protectedFocus(task(1, { startDate: day }), day), true);
});
test("explicit feedback may exclude non-protected work, never due-today work", () => {
  const memory = emptyFocusMemory();
  memory.preferences = [1, 2].map(taskId => ({ id: String(taskId), taskId, taskTitle: "Task", text: "Do not recommend this today.", createdAt: day }));
  const advice = [1, 2].map(taskId => ({ taskId, include: false, score: -100, reason: "User requested deferral." }));
  const result = rankFocus([task(1, { importance: "High", dueDate: tomorrow }), task(2, { dueDate: day })], day, memory, advice);
  assert.deepEqual(result.ids, [2]);
});

// ── Workload-aware focus: a busy day makes room by holding back optional low-priority quests ──
const committed = (count: number, minutes: number, high: number, firstId = 1) =>
  Array.from({ length: count }, (_, i) => task(firstId + i, { dueDate: day, duration: minutes, importance: i < high ? "High" : "Medium" }));
// Optional work: due tomorrow, so it is eligible but not committed for today; it needs high priority or the AI's include.
const optional = (id: number, importance: string, extra: Partial<FocusQuest> = {}) => task(id, { dueDate: tomorrow, importance, ...extra });
const advise = (quests: FocusQuest[]) => quests.map(q => ({ taskId: q.id, include: true, score: focusBaselineScore(q, undefined, day), reason: "Include" }));
const rankWith = (quests: FocusQuest[], tuning?: typeof DEFAULT_FOCUS_TUNING) =>
  rankFocus(quests, day, emptyFocusMemory(), advise(quests.filter(q => !protectedFocus(q, day))), tuning);
const listedExtras = (ids: number[]) => ids.filter(id => id > 100);

test("workload level is measured from what is due or starting today", () => {
  assert.equal(focusWorkload([], day).level, "light");
  assert.deepEqual(focusWorkload(committed(3, 30, 0), day), { level: "light", pressure: 2.1, committedMinutes: 90, questCount: 3, highPriorityCount: 0 });
  assert.equal(focusWorkload(committed(5, 30, 2), day).level, "normal");
  assert.equal(focusWorkload(committed(7, 60, 2), day).level, "busy");
  assert.equal(focusWorkload(committed(6, 90, 3), day).level, "heavy");
});

test("more priority, more quests and longer quests each raise the load", () => {
  const base = focusWorkload(committed(4, 30, 0), day).pressure;
  assert.ok(focusWorkload(committed(4, 30, 3), day).pressure > base, "more high-priority quests");
  assert.ok(focusWorkload(committed(6, 30, 0), day).pressure > base, "more quests");
  assert.ok(focusWorkload(committed(4, 90, 0), day).pressure > base, "longer quests");
});

test("starting-today quests count toward the load; optional and finished work does not", () => {
  const quests = [...committed(2, 30, 0), task(10, { startDate: day, duration: 60 }), optional(101, "Low", { duration: 600 }),
    task(11, { dueDate: day, duration: 600, completed: true }), task(12, { dueDate: day, duration: 600, questType: "reminder" })];
  const load = focusWorkload(quests, day);
  assert.equal(load.questCount, 3);
  assert.equal(load.committedMinutes, 120);
});

test("a quest with no duration is assumed to take 30 minutes", () => {
  assert.equal(focusWorkload([task(1, { dueDate: day }), task(2, { dueDate: day, duration: 0 })], day).committedMinutes, 60);
});

test("routine quests are the ones that repeat", () => {
  for (const recurType of ["daily", "weekly", "every 2 months", "3x week", "Monthly"]) assert.equal(isRoutine(task(1, { recurType })), true, recurType);
  for (const recurType of ["one-time", "⏳One-time", "none", "", null, undefined]) assert.equal(isRoutine(task(1, { recurType })), false, String(recurType));
});

test("a light day keeps every low-priority extra", () => {
  const quests = [...committed(2, 30, 0), ...[101, 102, 103, 104, 105, 106].map(id => optional(id, "Low"))];
  const result = rankWith(quests);
  assert.equal(result.workload?.level, "light");
  assert.equal(listedExtras(result.ids).length, 6);
  assert.equal(result.heldBack, 0);
  assert.doesNotMatch(result.message, /held back/);
});

test("a full day lists only a few low-priority extras", () => {
  const quests = [...committed(5, 30, 2), ...[101, 102, 103, 104, 105, 106, 107].map(id => optional(id, "Low"))];
  const result = rankWith(quests);
  assert.equal(result.workload?.level, "normal");
  assert.equal(listedExtras(result.ids).length, DEFAULT_FOCUS_TUNING.lowPriorityExtras.normal);
  assert.equal(result.heldBack, 3);
  assert.equal(result.total, 5 + 4);
  assert.match(result.message, /Full day: 3 lower-priority quests held back\./);
});

test("a busy day lists fewer low-priority extras and no routines", () => {
  const quests = [...committed(7, 60, 2),
    ...[101, 102, 103].map(id => optional(id, "Low")), ...[104, 105].map(id => optional(id, "Low", { recurType: "daily" }))];
  const result = rankWith(quests);
  assert.equal(result.workload?.level, "busy");
  assert.deepEqual(listedExtras(result.ids).sort(), [101, 102]);
  assert.equal(result.heldBack, 3);
  assert.match(result.message, /Busy day: 3 lower-priority quests held back\./);
});

test("a heavy day lists no low-priority extras, but still lists high-priority work", () => {
  const quests = [...committed(6, 90, 3), ...[101, 102, 103].map(id => optional(id, "Low")), optional(110, "Pareto")];
  const result = rankWith(quests);
  assert.equal(result.workload?.level, "heavy");
  assert.deepEqual(listedExtras(result.ids), [110]);
  assert.equal(result.heldBack, 3);
  assert.match(result.message, /Heavy day: 3 lower-priority quests held back\./);
});

test("when slots are limited, routines and non-deadline quests go first to the back", () => {
  const quests = [...committed(5, 30, 2),
    ...[201, 202, 203, 204, 205].map(id => optional(id, "Low", { recurType: "weekly" })),
    optional(101, "Low"), optional(102, "Low")];
  const ids = rankWith(quests).ids;
  assert.ok(ids.includes(101) && ids.includes(102), "non-routine quests take slots first");
  assert.equal(ids.filter(id => id > 200).length, 2, "routines fill only what is left");
  const tight = { ...DEFAULT_FOCUS_TUNING, lowPriorityExtras: { light: 1, normal: 1, busy: 1, heavy: 1 } };
  const picked = rankWith([...committed(2, 30, 0), optional(101, "Low"), optional(102, "Low", { questType: "deadline" })], tight).ids;
  assert.deepEqual(listedExtras(picked), [102], "a deadline quest beats a general one");
});

test("quests due or starting today are never held back, however busy the day", () => {
  const lowDueToday = Array.from({ length: 6 }, (_, i) => task(40 + i, { dueDate: day, importance: "Low", duration: 120, recurType: "daily" }));
  const result = rankFocus([...committed(6, 90, 3), ...lowDueToday], day, emptyFocusMemory());
  assert.equal(result.workload?.level, "heavy");
  for (const q of lowDueToday) assert.ok(result.ids.includes(q.id));
  assert.equal(result.heldBack, 0);
});

test("a quest the user explicitly asked for is not held back", () => {
  const memory = emptyFocusMemory();
  memory.preferences = [{ id: "p", taskId: 150, taskTitle: "Task 150", text: "This matters to me today.", createdAt: day }];
  const quests = [...committed(6, 90, 3), optional(150, "Low"), optional(151, "Low")];
  const advice = [150, 151].map(taskId => ({ taskId, include: true, score: 50, reason: "Wanted" }));
  const ids = rankFocus(quests, day, memory, advice).ids;
  assert.ok(ids.includes(150));
  assert.ok(!ids.includes(151));
});

test("AI advice cannot bring held-back quests back on a heavy day", () => {
  const lows = [101, 102, 103].map(id => optional(id, "Low"));
  const advice = lows.map(q => ({ taskId: q.id, include: true, score: 100, reason: "Include" }));
  const result = rankFocus([...committed(6, 90, 3), ...lows], day, emptyFocusMemory(), advice);
  assert.deepEqual(listedExtras(result.ids), []);
  assert.equal(result.mode, "ai");
});

test("limits come from the tuning, so an account can override them later", () => {
  const quests = [...committed(6, 90, 3), ...[101, 102, 103].map(id => optional(id, "Low"))];
  const generous = { ...DEFAULT_FOCUS_TUNING, lowPriorityExtras: { ...DEFAULT_FOCUS_TUNING.lowPriorityExtras, heavy: 2 }, routinesAllowed: { ...DEFAULT_FOCUS_TUNING.routinesAllowed, heavy: true } };
  assert.equal(listedExtras(rankWith(quests, generous).ids).length, 2);
  const eager = { ...DEFAULT_FOCUS_TUNING, levelStarts: { normal: 50, busy: 60, heavy: 70 } };
  assert.equal(rankWith(quests, eager).workload?.level, "light");
  assert.equal(listedExtras(rankWith(quests, eager).ids).length, 3);
});

test("a day with nothing committed has no workload pressure and holds nothing back", () => {
  const result = rankWith([optional(101, "Low"), optional(102, "Medium")]);
  assert.deepEqual(result.workload, { level: "light", pressure: 0, committedMinutes: 0, questCount: 0, highPriorityCount: 0 });
  assert.equal(result.heldBack, 0);
  assert.deepEqual(result.ids.sort(), [101, 102]);
});

// ── Feedback with an action: move into Smart Focus, take off, or keep where it is ──
const withAction = (taskId: number, action: FocusAction, inFocus?: boolean) => {
  const memory = emptyFocusMemory();
  memory.preferences = [{ id: `p${taskId}${action}`, taskId, taskTitle: `Task ${taskId}`, text: "Because.", createdAt: day, action, ...(inFocus === undefined ? {} : { inFocus }) }];
  return memory;
};

const fullList = () => Array.from({ length: 10 }, (_, index) => task(index + 10, { importance: "High", dueDate: tomorrow }));

test("moving a quest into Smart Focus lists it even when the list is full and nothing else qualifies it", () => {
  const quests = [...fullList(), task(1, { importance: "Low" })];
  assert.ok(!rankFocus(quests, day, emptyFocusMemory()).ids.includes(1));
  const result = rankFocus(quests, day, withAction(1, "include", false));
  assert.ok(result.ids.includes(1));
  assert.equal(result.reasons[1], "You moved this into Smart Focus.");
});

test("a move into Smart Focus beats the model saying no, and outranks other optional work", () => {
  const quests = [task(1, { importance: "Low" }), task(2, { importance: "Pareto", dueDate: tomorrow })];
  const memory = withAction(1, "include", false);
  const advice = [{ taskId: 1, include: false, score: -100, reason: "Skip" }];
  assert.deepEqual(rankFocus(quests, day, memory, advice).ids, [1, 2]);
});

test("a move into Smart Focus survives a heavy day", () => {
  const heavy = committed(6, 90, 3);
  const result = rankFocus([...heavy, task(150, { importance: "Low" }), task(151, { importance: "Low" })], day, withAction(150, "include", false));
  assert.equal(result.workload?.level, "heavy");
  assert.ok(result.ids.includes(150));
  assert.ok(!result.ids.includes(151));
});

test("a move into Smart Focus brings in a quest that has not started yet", () => {
  const quests = [task(7, { startDate: "2026-10-20", importance: "Low" })];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory()).ids, []);
  assert.deepEqual(rankFocus(quests, day, withAction(7, "include", false)).ids, [7]);
});

test("a move into Smart Focus beats today's Not today, but never revives finished work or reminders", () => {
  const memory = withAction(1, "include", false);
  memory.dismissals = [{ taskId: 1, taskTitle: "Task 1", day }];
  assert.deepEqual(rankFocus([task(1, { startDate: "2026-10-01", importance: "Low" })], day, memory).ids, [1]);
  const gone = [task(2, { completed: true }), task(3, { recycled: true }), task(4, { questType: "reminder" })];
  const more = { ...emptyFocusMemory(), preferences: [2, 3, 4].map(id => withAction(id, "include").preferences[0]) };
  assert.deepEqual(rankFocus(gone, day, more).ids, []);
});

test("a moved-in quest is not cut off by the list cap", () => {
  const many = Array.from({ length: 12 }, (_, index) => task(index + 1, { dueDate: day }));
  const mine = task(99, { startDate: "2026-10-01", importance: "Low", dueDate: "2027-01-01T00:00:00.000Z" });
  const result = rankFocus([...many, mine], day, withAction(99, "include", false));
  assert.equal(result.protectedCount, 12);
  assert.equal(result.ids.length, 13);
  assert.equal(result.ids.at(-1), 99);
});

test("taking a quest off Smart Focus removes it, even high-priority work and against the model", () => {
  const quests = [task(1, { importance: "Pareto", dueDate: tomorrow }), task(2, { importance: "High", dueDate: tomorrow })];
  const advice = quests.map(q => ({ taskId: q.id, include: true, score: 100, reason: "Include" }));
  assert.deepEqual(rankFocus(quests, day, withAction(1, "exclude", true), advice).ids, [2]);
});

test("taking a quest off removes work that is due or starting today, but the model alone cannot", () => {
  const quests = [task(1, { dueDate: day }), task(2, { startDate: day }), task(3, { dueDate: day })];
  const memory = withAction(1, "exclude", true);
  memory.preferences.push({ ...memory.preferences[0], id: "again", taskId: 2 });
  const advice = quests.map(q => ({ taskId: q.id, include: false, score: -100, reason: "Exclude" }));
  assert.deepEqual(rankFocus(quests, day, memory).ids, [3]);
  assert.deepEqual(rankFocus(quests, day, memory, advice).ids, [3]);
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), advice).ids.sort(), [1, 2, 3]);
});

test("moving a taken-off quest back in brings overdue work back", () => {
  const quests = [task(1, { dueDate: "2026-10-01T00:00:00.000Z" })];
  const memory = withAction(1, "exclude", true);
  assert.deepEqual(rankFocus(quests, day, memory).ids, []);
  memory.preferences.push({ ...memory.preferences[0], id: "back", action: "include", inFocus: false });
  assert.deepEqual(rankFocus(quests, day, memory).ids, [1]);
});

test("keeping a quest in Smart Focus protects it from being held back and is explained", () => {
  const heavy = committed(6, 90, 3);
  const extras = [task(150, { importance: "Low", dueDate: tomorrow }), task(151, { importance: "Low", dueDate: tomorrow })];
  const result = rankFocus([...heavy, ...extras], day, withAction(150, "keep", true), advise(extras));
  assert.ok(result.ids.includes(150));
  assert.ok(!result.ids.includes(151));
  assert.equal(result.reasons[150], "You confirmed this belongs in Smart Focus.");
});

test("keeping a quest out only nudges its order; it is not a hard exclusion", () => {
  const quests = [task(1, { importance: "High", dueDate: tomorrow }), task(2, { importance: "High", dueDate: tomorrow })];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory()).ids, [1, 2]);
  assert.deepEqual(rankFocus(quests, day, withAction(1, "keep", false)).ids, [2, 1]);
});

test("the latest action on a quest wins", () => {
  const memory = withAction(1, "include", false);
  memory.preferences.push({ id: "later", taskId: 1, taskTitle: "Task 1", text: "Changed my mind.", createdAt: day, action: "exclude", inFocus: true });
  assert.equal(focusStances(memory).get(1)?.action, "exclude");
  assert.deepEqual(rankFocus([task(1, { importance: "High" })], day, memory).ids, []);
});

test("older text-only preferences have no action and change nothing by themselves", () => {
  const memory = emptyFocusMemory();
  memory.preferences = [{ id: "old", taskId: 1, taskTitle: "Task 1", text: "Context only.", createdAt: day }];
  assert.equal(focusStances(memory).size, 0);
  assert.deepEqual(rankFocus([task(1, { importance: "High", dueDate: tomorrow })], day, memory).ids, [1]);
});

test("each action is described in plain words", () => {
  assert.equal(focusActionLabel({ action: "include" }), "Moved into Smart Focus");
  assert.equal(focusActionLabel({ action: "exclude" }), "Taken off Smart Focus");
  assert.equal(focusActionLabel({ action: "keep", inFocus: true }), "Kept in Smart Focus");
  assert.equal(focusActionLabel({ action: "keep", inFocus: false }), "Kept out of Smart Focus");
  assert.equal(focusActionLabel({ action: "keep" }), "Kept where it was");
  assert.equal(focusActionLabel({}), null);
});

const orderOf = (quests: FocusQuest[], advice?: { taskId: number; include: boolean; score: number; reason: string }[]) =>
  rankFocus(quests, day, emptyFocusMemory(), advice).ids;
const ready = (id: number, extra: Partial<FocusQuest> = {}) => task(id, { startDate: "2026-10-01", importance: "High", ...extra });
const ask = (taskId: number, score: number) => ({ taskId, include: true, score, reason: "r" });

const due12 = "2026-10-12T00:00:00.000Z";
const sameDay = () => [ready(1, { importance: "Low", dueDate: due12 }), ready(2, { importance: "High", dueDate: due12 }), ready(3, { importance: "Medium", dueDate: due12 })];

test("without the model, one due date is ordered by importance", () => {
  assert.deepEqual(orderOf(sameDay()), [2, 3, 1]);
});

test("with the model, one due date is ordered by its score, even when that puts a lower importance first", () => {
  assert.deepEqual(orderOf(sameDay(), [ask(1, 100), ask(2, -100), ask(3, 0)]), [1, 3, 2]);
  assert.deepEqual(orderOf(sameDay(), [ask(1, 30), ask(2, 40), ask(3, 35)]), [2, 3, 1], "scores that stay near their importance keep its order");
});

test("a quest the model did not score keeps its importance baseline, so scored and unscored quests compare fairly", () => {
  assert.deepEqual(orderOf(sameDay(), [ask(1, 90)]), [1, 2, 3], "Low scored 90 beats High (baseline 40) and Medium (0)");
  assert.deepEqual(orderOf(sameDay(), [ask(3, -90)]), [2, 1, 3], "Medium scored -90 falls below Low (baseline -40)");
  assert.deepEqual(orderOf(sameDay(), []), [2, 3, 1], "advice that scores nothing changes nothing");
});

test("the baseline is 20 points per importance level around Medium, shifted by the work-filter weighting", () => {
  const at = (importance: string, extra: Partial<FocusQuest> = {}) => focusBaselineScore(task(1, { importance, ...extra }), undefined, day);
  assert.deepEqual(["Pareto", "High", "Med-High", "Medium", "Med-Low", "Low"].map((level) => at(level)), [60, 40, 20, 0, -20, -40]);
  assert.equal(focusBaselineScore(task(1, { importance: "Medium", businessWorkFilter: "Apple" }), APPLE_WEEKDAY_PROFILE, "2026-10-12"), 20, "Apple counts a level higher on a Monday");
  assert.equal(focusBaselineScore(task(1, { importance: "Medium", businessWorkFilter: "Apple" }), APPLE_WEEKDAY_PROFILE, "2026-10-11"), -20, "and a level lower on a Sunday");
});

test("the model never moves a quest across due dates or out of its group", () => {
  const quests = [
    ready(1, { importance: "Low", dueDate: "2026-10-11T00:00:00.000Z" }),
    ready(2, { importance: "Pareto", dueDate: due12 }),
    ready(3, { importance: "Pareto", dueDate: "2026-10-13T00:00:00.000Z" }),
    ready(4, { importance: "Pareto", startDate: day }),
  ];
  assert.deepEqual(orderOf(quests, [ask(1, -100), ask(2, 100), ask(3, 100), ask(4, 100)]).slice(0, 2), [1, 2], "overdue, then due today, whatever the scores");
  assert.deepEqual(orderOf(quests, [ask(1, -100), ask(2, 100), ask(3, 100), ask(4, 100)]), [1, 2, 4, 3], "then starts today, then tomorrow");
});

test("an earlier due date comes first, and undated work is not listed at all", () => {
  const quests = [
    ready(1, { importance: "Pareto", dueDate: "2026-10-13T00:00:00.000Z" }),
    ready(2, { importance: "Low", dueDate: "2026-10-12T00:00:00.000Z" }),
    ready(3, { importance: "Low", dueDate: "2026-10-09T00:00:00.000Z" }),
    ready(4, { importance: "Pareto" }),
  ];
  assert.deepEqual(orderOf(quests), [3, 2, 1]);
});

test("overdue and due-today come first, then quests starting today, then what is due tomorrow", () => {
  const quests = [
    ready(1, { importance: "Pareto", dueDate: "2026-10-13T00:00:00.000Z" }),
    ready(2, { importance: "Low", startDate: day }),
    ready(3, { importance: "Low", dueDate: "2026-10-12T00:00:00.000Z" }),
    ready(4, { importance: "Low", dueDate: "2026-10-10T00:00:00.000Z" }),
  ];
  assert.deepEqual(orderOf(quests, [ask(1, 100)]), [4, 3, 2, 1]);
});

test("quests a user moved in still lead their group, ahead of higher importance", () => {
  const memory = { ...emptyFocusMemory(), enabled: true, preferences: [{ id: "p", taskId: 2, taskTitle: "Task 2", text: "wanted", createdAt: "2026-10-12T00:00:00.000Z", action: "include" as const }] };
  const quests = [ready(1, { importance: "Pareto", dueDate: tomorrow }), task(2, { startDate: "2026-10-01", importance: "Low" })];
  assert.deepEqual(rankFocus(quests, day, memory).ids, [2, 1]);
});

// ── Smart Focus lists today's work, plus what is due tomorrow when it is high priority or the AI includes it; nothing pads the list ──
const dueToday = (count: number, firstId = 1) => Array.from({ length: count }, (_, index) => task(firstId + index, { dueDate: `${day}T00:00:00.000Z`, importance: "High" }));
const backlog = (count: number, firstId = 100) => Array.from({ length: count }, (_, index) => task(firstId + index, { importance: "Low" }));
const backlogIds = (ids: number[]) => ids.filter(id => id >= 100);
const inDays = (n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const include = (...ids: number[]) => ids.map(taskId => ({ taskId, include: true, score: 100, reason: "Include" }));

test("a full day of committed work leaves no room, so the backlog stays out", () => {
  const result = rankFocus([...dueToday(12), ...backlog(8)], day, emptyFocusMemory());
  assert.equal(result.ids.length, 12);
  assert.deepEqual(backlogIds(result.ids), []);
});

test("finishing the essentials does not let later or undated work in", () => {
  const later = [task(50, { importance: "High", dueDate: inDays(3) }), task(51, { importance: "Medium", dueDate: inDays(8) }), task(52, { importance: "High", startDate: "2026-10-10", dueDate: inDays(5) })];
  const all = [...dueToday(12), ...backlog(20), ...later];
  const morning = rankFocus(all, day, emptyFocusMemory());
  const done = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const evening = rankFocus(all.map(q => done.has(q.id) ? { ...q, completed: true } : q), day, emptyFocusMemory());
  assert.equal(morning.workload?.level, "heavy");
  assert.equal(evening.workload?.level, "light");
  assert.deepEqual(evening.ids, [10, 11, 12]);
  assert.equal(evening.total, 3);
  assert.doesNotMatch(evening.message, /room|added/);
  assert.deepEqual(rankFocus(all.map(q => ({ ...q, completed: q.id <= 12 })), day, emptyFocusMemory(), include(...all.map(q => q.id))).ids, []);
});

test("today's lower-priority work always appears, and later-due work never takes its place", () => {
  const todays = [task(1, { importance: "High", dueDate: day }), task(2, { importance: "Medium", dueDate: day }), task(3, { importance: "Low", dueDate: day }),
    task(4, { importance: "Low", dueDate: day }), task(5, { importance: "High", dueDate: day })];
  const later = [11, 12, 13, 14].map((id, i) => task(id, { importance: i % 2 ? "High" : "Medium", dueDate: inDays([2, 3, 5, 8][i]) }));
  const yesterday = [21, 22, 23].map((id, i) => task(id, { importance: ["Pareto", "High", "Medium"][i], startDate: "2026-10-11", dueDate: inDays([3, 6, 10][i]) }));
  const quests = [...later, ...yesterday, ...todays];
  const morning = rankFocus(quests, day, emptyFocusMemory());
  assert.deepEqual(morning.ids, [1, 5, 2, 3, 4], "only what is due today, all of it, highest importance first");
  assert.equal(morning.total, 5);
  const afterHigh = rankFocus(quests.map(q => q.id === 1 || q.id === 5 ? { ...q, completed: true } : q), day, emptyFocusMemory());
  assert.deepEqual(afterHigh.ids, [2, 3, 4], "the low-priority work due today stays, and nothing later moves up");
  assert.equal(afterHigh.total, 3);
  const everyone = include(...quests.map(q => q.id));
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), everyone).ids.sort(), [1, 2, 3, 4, 5], "not even when the AI asks for them");
});

test("high-priority work due tomorrow follows today's work; other tomorrow work needs the AI; 2+ days out never qualifies", () => {
  const quests = [task(1, { importance: "Low", dueDate: day }), task(2, { importance: "High", dueDate: tomorrow }), task(3, { importance: "Medium", dueDate: tomorrow }),
    task(4, { importance: "High", dueDate: inDays(2) }), task(5, { importance: "Pareto", dueDate: inDays(7) })];
  const plain = rankFocus(quests, day, emptyFocusMemory());
  assert.deepEqual(plain.ids, [1, 2], "a Medium quest due tomorrow is not listed without the AI");
  assert.equal(plain.reasons[2], "High-priority work due tomorrow.");
  const asked = rankFocus(quests, day, emptyFocusMemory(), [{ taskId: 3, include: true, score: 10, reason: "" }, { taskId: 4, include: true, score: 100, reason: "Include" }, { taskId: 5, include: true, score: 100, reason: "Include" }]);
  assert.deepEqual(asked.ids, [1, 2, 3], "the AI brings in what is due tomorrow, but never a quest due in 2 days, even at 100");
  assert.equal(asked.reasons[3], "Due tomorrow.");
  assert.equal(rankFocus(quests, day, emptyFocusMemory(), [{ taskId: 3, include: false, score: -50, reason: "Skip" }]).ids.includes(3), false);
});

test("a start date that is not today brings in nothing by itself; a start today is protected", () => {
  const quests = [
    task(1, { startDate: "2026-10-01", dueDate: inDays(5), importance: "Pareto" }), task(2, { startDate: "2026-10-11", dueDate: inDays(9), importance: "Low" }),
    task(3, { startDate: "2026-10-05", importance: "High" }), task(4, { startDate: tomorrow, dueDate: tomorrow, importance: "High" }),
    task(5, { startDate: day, dueDate: inDays(9), importance: "Low" }), task(6, { startDate: "2026-10-11", dueDate: tomorrow, importance: "Medium" }),
  ];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory()).ids, [5], "starts today is the only listed quest");
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), include(1, 2, 3, 4, 6)).ids, [5, 6], "the AI can add a started quest due tomorrow, not one that has not started");
  assert.equal(rankFocus(quests, day, emptyFocusMemory()).protectedCount, 1);
  assert.equal(rankFocus(quests, day, emptyFocusMemory()).reasons[5], "Protected: starts today.");
  assert.equal(eligibleFocus(quests[3], day), false);
});

test("with nothing due today or tomorrow the list is empty", () => {
  const quests = [...backlog(5), task(1, { importance: "Pareto", startDate: "2026-10-01" }), task(2, { importance: "High", dueDate: inDays(2) }), task(3, { importance: "High", dueDate: inDays(30), startDate: "2026-10-01" })];
  const result = rankFocus(quests, day, emptyFocusMemory(), include(...quests.map(q => q.id)));
  assert.deepEqual(result.ids, []);
  assert.equal(result.total, 0);
  assert.equal(result.protectedCount, 0);
  assert.equal(result.heldBack, 0);
  assert.deepEqual(rankFocus([], day, emptyFocusMemory()).ids, []);
});

test("a user's move in brings in later-due work; the AI's include alone does not", () => {
  const quests = [task(1, { importance: "Low", dueDate: inDays(8) }), task(2, { importance: "Medium", dueDate: inDays(8), startDate: "2026-10-01" }), task(3, { importance: "Low" })];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), include(1, 2, 3)).ids, []);
  const result = rankFocus(quests, day, withAction(1, "include", false), include(1, 2, 3));
  assert.deepEqual(result.ids, [1]);
  assert.equal(result.reasons[1], "You moved this into Smart Focus.");
  assert.deepEqual(rankFocus(quests, day, withAction(3, "include", false)).ids, [3]);
});

test("no message or reason talks about room in the list", () => {
  const scenarios = [
    rankFocus([...dueToday(12), ...backlog(8)], day, emptyFocusMemory()), rankFocus(backlog(30), day, emptyFocusMemory()), rankFocus([], day, emptyFocusMemory()),
    rankFocus(dueToday(2), day, emptyFocusMemory(), include(1)), rankWith([...committed(2, 30, 0), optional(101, "Low")]),
    rankWith([...committed(6, 90, 3), optional(101, "Low"), optional(102, "Low")]),
  ];
  for (const result of scenarios) {
    assert.doesNotMatch(result.message, /room|more added/i);
    for (const reason of Object.values(result.reasons)) assert.doesNotMatch(reason, /room|Added because/i);
  }
});

test("the list is only what qualifies: total is the listed count, however light the day", () => {
  assert.deepEqual(rankFocus(backlog(30), day, emptyFocusMemory()).ids, []);
  assert.equal(rankFocus(backlog(30), day, emptyFocusMemory()).total, 0);
  const heavy = committed(6, 90, 3);
  const result = rankFocus([...heavy, ...backlog(20)], day, emptyFocusMemory());
  assert.equal(result.workload?.level, "heavy");
  assert.deepEqual(backlogIds(result.ids), []);
  const light = rankFocus([...committed(2, 30, 0), ...backlog(20)], day, emptyFocusMemory());
  assert.equal(light.workload?.level, "light");
  assert.equal(light.total, 2);
  assert.equal(light.ids.length, light.total);
});

test("work due tomorrow that cannot or should not be listed stays out", () => {
  const memory = withAction(103, "exclude", true);
  memory.dismissals = [{ taskId: 102, taskTitle: "Task 102", day }];
  const low = (id: number, extra: Partial<FocusQuest> = {}) => task(id, { importance: "Low", dueDate: tomorrow, ...extra });
  const quests = [
    low(100), low(101, { startDate: "2026-10-20" }), low(102), low(103), low(104), low(105, { completed: true }),
    low(106, { questType: "reminder" }), low(107), low(108, { recycled: true }),
  ];
  const advice = [...include(100, 101, 102, 103, 105, 106, 107, 108), { taskId: 104, include: false, score: -50, reason: "Skip" }];
  assert.deepEqual(rankFocus(quests, day, memory, advice).ids.sort(), [100, 107]);
});

test("routines due tomorrow are listed only on days that allow them", () => {
  const quests = [task(100, { importance: "Low", recurType: "Weekly", dueDate: tomorrow }), task(101, { importance: "Low", dueDate: tomorrow })];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), include(100, 101)).ids.sort(), [100, 101]);
  const tuning = { ...DEFAULT_FOCUS_TUNING, routinesAllowed: { light: false, normal: false, busy: false, heavy: false } };
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory(), include(100, 101), tuning).ids, [101]);
});


// ── Work-filter weighting: Apple counts a level higher on weekdays and a level lower on weekends ──
const MONDAY = "2026-10-12", FRIDAY = "2026-10-16", SATURDAY = "2026-10-17", SUNDAY = "2026-10-18";
const appleMemory = (): FocusMemory => ({ ...emptyFocusMemory(), profile: APPLE_WEEKDAY_PROFILE });
// Work-filter fixtures are due on MONDAY (protected); rankOn moves them to the day being ranked.
const started = (id: number, workFilter: string, importance = "Medium", extra: Partial<FocusQuest> = {}) =>
  task(id, { dueDate: MONDAY, importance, businessWorkFilter: workFilter, ...extra });
const rankOn = (quests: FocusQuest[], onDay: string, memory = appleMemory()) =>
  rankFocus(quests.map(q => q.dueDate === MONDAY ? { ...q, dueDate: onDay } : q), onDay, memory);

test("the preloaded profile weights Apple up on every weekday", () => {
  const quests = [started(1, "General"), started(2, "MW"), started(3, "Apple"), started(4, "GPR")];
  for (const weekday of [MONDAY, FRIDAY]) assert.deepEqual(rankOn(quests, weekday).ids, [3, 1, 2, 4], weekday);
});

test("on weekends Apple counts for less than the other work filters", () => {
  const quests = [started(1, "General"), started(2, "MW"), started(3, "Apple"), started(4, "GPR")];
  for (const weekend of [SATURDAY, SUNDAY]) assert.deepEqual(rankOn(quests, weekend).ids, [1, 2, 4, 3], weekend);
});

test("the weight is a level, not an override: due date and bigger importance gaps still win", () => {
  const quests = [started(1, "Apple", "Low"), started(2, "General", "Medium"), started(3, "General", "High"), started(4, "Apple", "Medium", { dueDate: "2026-10-05T00:00:00.000Z" })];
  assert.deepEqual(rankOn(quests, MONDAY).ids, [4, 3, 2, 1]);
  const sameDay = [started(1, "General", "Med-High"), started(2, "Apple", "Medium")];
  assert.deepEqual(rankOn(sameDay, MONDAY).ids, [1, 2], "a tie on weighted importance falls to the usual tie-break");
});

test("with no profile, work filters change nothing", () => {
  const quests = [started(1, "General"), started(2, "MW"), started(3, "Apple")];
  assert.deepEqual(rankOn(quests, MONDAY, emptyFocusMemory()).ids, [1, 2, 3]);
  assert.deepEqual(rankOn(quests, SATURDAY, emptyFocusMemory()).ids, [1, 2, 3]);
});

test("the older Apple flag and loose spelling both count as Apple", () => {
  assert.equal(workFilterOf({ apple: true, businessWorkFilter: "General" }), "Apple");
  const quests = [started(1, "General"), task(2, { dueDate: MONDAY, importance: "Medium", apple: true }), started(3, " apple ")];
  assert.deepEqual(rankOn(quests, MONDAY).ids, [2, 3, 1]);
});

test("the step is clamped and bad values count as nothing", () => {
  const profile = (weekday: unknown, weekend: unknown) => ({ workFilters: { Apple: { weekday, weekend } as never } });
  const apple = { businessWorkFilter: "Apple" };
  assert.equal(workFilterStep(profile(10, -10), apple, MONDAY), 3);
  assert.equal(workFilterStep(profile(10, -10), apple, SATURDAY), -3);
  assert.equal(workFilterStep(profile("x", undefined), apple, MONDAY), 0);
  assert.equal(workFilterStep(profile(1.6, 0), apple, MONDAY), 2);
  assert.equal(workFilterStep(undefined, apple, MONDAY), 0);
  assert.equal(workFilterStep(profile(1, 1), { businessWorkFilter: null }, MONDAY), 0);
  assert.equal(isWeekendDay(SATURDAY) && isWeekendDay(SUNDAY) && !isWeekendDay(FRIDAY) && !isWeekendDay(MONDAY), true);
});

test("an Apple quest says why it moved: counts for more on weekdays, for less on weekends", () => {
  const quests = [started(1, "Apple"), started(2, "General")];
  assert.match(rankOn(quests, MONDAY).reasons[1], /Apple work counts for more on weekdays\./);
  assert.match(rankOn(quests, SATURDAY).reasons[1], /Apple work counts for less on weekends\./);
  assert.doesNotMatch(rankOn(quests, MONDAY).reasons[2], /counts for/);
  assert.doesNotMatch(rankOn(quests, MONDAY, emptyFocusMemory()).reasons[1], /counts for/);
});

test("a weighted-up Apple quest also counts as high priority, so a busy day does not hold it back", () => {
  const heavy = committed(6, 90, 3);
  const extras = [started(150, "Apple", "Medium", { dueDate: tomorrow }), started(151, "General", "Medium", { dueDate: tomorrow })];
  const weekday = rankFocus([...heavy, ...extras], MONDAY, appleMemory(), advise(extras));
  assert.equal(weekday.workload?.level, "heavy");
  assert.ok(weekday.ids.includes(150) && !weekday.ids.includes(151));
});

// ── Rank higher / rank lower: the user steers the order, not just what is listed ──
const asked = (...entries: [number, FocusAction][]): FocusMemory => ({
  ...emptyFocusMemory(),
  preferences: entries.map(([taskId, action], index) => ({ id: `o${index}`, taskId, taskTitle: `Task ${taskId}`, text: "Because.", createdAt: day, action, inFocus: true })),
});
const trio = () => [started(1, "General", "High"), started(2, "General", "Medium"), started(3, "General", "Low")];

test("rank higher moves a quest to the front of its group, ahead of importance", () => {
  assert.deepEqual(rankFocus(trio(), day, emptyFocusMemory()).ids, [1, 2, 3]);
  assert.deepEqual(rankFocus(trio(), day, asked([3, "higher"])).ids, [3, 1, 2]);
});

test("rank lower moves a quest to the back of its group", () => {
  assert.deepEqual(rankFocus(trio(), day, asked([1, "lower"])).ids, [2, 3, 1]);
});

test("rank higher beats an earlier due date, but not work that is overdue or due today", () => {
  const quests = [started(1, "General", "High", { dueDate: "2026-10-05T00:00:00.000Z" }), started(2, "General", "Low"), started(3, "General", "High", { dueDate: tomorrow })];
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory()).ids, [1, 2, 3]);
  assert.deepEqual(rankFocus(quests, day, asked([2, "higher"])).ids, [2, 1, 3], "ahead of an overdue quest in the same group");
  assert.deepEqual(rankFocus(quests, day, asked([3, "higher"])).ids, [1, 2, 3], "one step from tomorrow's work still sits below what is due today");
});

test("within today's committed work, rank higher and lower reorder it", () => {
  const quests = dueToday(4);
  assert.deepEqual(rankFocus(quests, day, emptyFocusMemory()).ids, [1, 2, 3, 4]);
  assert.deepEqual(rankFocus(quests, day, asked([4, "higher"], [1, "lower"])).ids, [4, 2, 3, 1]);
});

test("ranking requests add up, and opposite ones cancel", () => {
  assert.deepEqual(rankFocus(trio(), day, asked([3, "higher"], [3, "lower"])).ids, [1, 2, 3], "higher then lower is back to normal");
  assert.deepEqual([...focusOrderShifts(asked([3, "higher"], [3, "lower"], [2, "higher"]))], [[2, 1]], "no net push is left out");
  assert.deepEqual([...focusOrderShifts(asked([3, "higher"], [3, "higher"], [2, "lower"]))].sort(), [[2, -1], [3, 2]]);
  assert.equal(focusOrderShifts(asked(...Array.from({ length: 6 }, () => [3, "higher"] as [number, FocusAction]))).get(3), 3, "three steps at most");
  assert.equal(focusOrderShifts(asked(...Array.from({ length: 6 }, () => [3, "lower"] as [number, FocusAction]))).get(3), -3);
});

test("a ranking request does not disturb placement actions", () => {
  const memory = asked([2, "include"], [2, "higher"]);
  assert.equal(focusStances(memory).get(2)?.action, "include", "a ranking request does not replace a move-in");
  assert.equal(focusOrderShifts(memory).get(2), 1);
  const lowered = asked([2, "include"], [2, "lower"], [1, "higher"]);
  assert.deepEqual(rankFocus([started(1, "General", "Low"), started(2, "General", "Low")], day, lowered).ids, [1, 2], "ranking steps move even a moved-in quest");
});

// The real case: a quest that starts today, behind ten that are due today. One step never got past them.
const behindDueToday = () => [...dueToday(10), task(50, { startDate: `${day}T07:00:00.000Z`, importance: "Medium" })];

test("rank higher on a starts-today quest first lifts it past everything due today, not only within its own group", () => {
  assert.equal(rankFocus(behindDueToday(), day, emptyFocusMemory()).ids.at(-1), 50, "starts at the back of the list");
  assert.equal(rankFocus(behindDueToday(), day, asked([50, "higher"])).ids[0], 50, "one request moves it to the front");
});

test("each further request moves a quest up another group", () => {
  const quests = [...dueToday(3), task(40, { startDate: `${day}T07:00:00.000Z` }), started(60, "General", "High", { dueDate: tomorrow })];
  const at = (steps: number) => rankFocus(quests, day, asked(...Array.from({ length: steps }, () => [60, "higher"] as [number, FocusAction]))).ids.indexOf(60);
  assert.equal(at(0), 4, "the main group, after everything above it");
  assert.equal(at(1), 3, "ahead of the main group's other quests, after starts-today");
  assert.equal(at(2), 0, "past starts-today and everything due today");
  assert.equal(at(3), 0);
});

test("each request down moves a quest down a group too, so an overdue quest can end up last", () => {
  const quests = [...dueToday(3), task(40, { startDate: `${day}T07:00:00.000Z` }), started(60, "General", "High", { dueDate: tomorrow })];
  const ids = (steps: number) => rankFocus(quests, day, asked(...Array.from({ length: steps }, () => [1, "lower"] as [number, FocusAction]))).ids;
  assert.deepEqual(ids(0), [1, 2, 3, 40, 60]);
  assert.deepEqual(ids(1), [2, 3, 40, 1, 60], "down into starts-today, at the back of it");
  assert.deepEqual(ids(2), [2, 3, 40, 60, 1], "down into the main group, at the back of it");
  assert.deepEqual(ids(3), [2, 3, 40, 60, 1], "and never past the end");
});

test("a ranked quest explains itself and is never trimmed from the list", () => {
  const result = rankFocus(trio(), day, asked([3, "higher"], [1, "lower"]));
  assert.match(result.reasons[3], /You asked for this to rank higher\./);
  assert.match(result.reasons[1], /You asked for this to rank lower\./);
  assert.doesNotMatch(result.reasons[2], /You asked/);
  const heavy = committed(6, 90, 3);
  const extras = [started(150, "General", "Low", { dueDate: tomorrow }), started(151, "General", "Low", { dueDate: tomorrow })];
  const busy = rankFocus([...heavy, ...extras], day, asked([150, "lower"]), advise(extras));
  assert.equal(busy.workload?.level, "heavy");
  assert.ok(busy.ids.includes(150) && !busy.ids.includes(151), "a quest the user ranked is not held back");
  const crowded = [...dueToday(12), started(99, "General", "Low", { dueDate: tomorrow })];
  const full = rankFocus(crowded, day, asked([99, "lower"]), advise(crowded.slice(12)));
  assert.equal(full.ids.at(-1), 99, "past the list size, still listed");
});

test("rank higher and lower are described in plain words", () => {
  assert.equal(focusActionLabel({ action: "higher" }), "Ranked higher in Smart Focus");
  assert.equal(focusActionLabel({ action: "lower" }), "Ranked lower in Smart Focus");
});

test("a quest's group is 3 when overdue or due today, 2 when it starts today, otherwise 1", () => {
  assert.equal(focusGroup(task(1, { dueDate: "2026-10-01T00:00:00.000Z" }), day), 3);
  assert.equal(focusGroup(task(1, { dueDate: `${day}T00:00:00.000Z` }), day), 3);
  assert.equal(focusGroup(task(1, { startDate: `${day}T00:00:00.000Z` }), day), 2);
  assert.equal(focusGroup(task(1, { startDate: `${day}T00:00:00.000Z`, dueDate: "2026-12-01T00:00:00.000Z" }), day), 2);
  assert.equal(focusGroup(task(1, { dueDate: "2026-12-01T00:00:00.000Z", startDate: "2026-10-01T00:00:00.000Z" }), day), 1);
  assert.equal(focusGroup(task(1), day), 1);
});
