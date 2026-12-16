import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { QueryClient } from "@tanstack/react-query";
import { calendarEventsFreshness, calendarEventsKey, eventColor, eventTimeRange, eventsOnDay, eventsStartingOn, mergeEventLists, monthsAround, overlapColumns, sameDay, type DayEvent } from "./calendar-day";
import { invalidateCalendarEvents, syncCalendarWithTasks } from "./queryClient";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const ev = (id: string, start: string, end: string, extra: Partial<DayEvent> = {}): DayEvent => ({ id, title: id, start, end, ...extra });
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the months to read for a day are its own and both neighbours, across a year change", () => {
  assert.deepEqual(monthsAround(new Date(2026, 11, 16)), [{ year: 2026, month: 10 }, { year: 2026, month: 11 }, { year: 2027, month: 0 }]);
  assert.deepEqual(monthsAround(new Date(2026, 0, 1)), [{ year: 2025, month: 11 }, { year: 2026, month: 0 }, { year: 2026, month: 1 }]);
  assert.deepEqual(calendarEventsKey(2026, 11), ["/api/google-calendar/events?year=2026&month=11"]);
});

test("month lists merge into one, each event once, and the first list's copy wins", () => {
  const merged = mergeEventLists([[ev("a", at(2026, 12, 16, 9), at(2026, 12, 16, 10), { title: "own" })], [ev("a", at(2026, 12, 16, 9), at(2026, 12, 16, 10), { title: "stale copy" }), ev("b", at(2026, 12, 31, 20), at(2026, 12, 31, 21))], undefined]);
  assert.deepEqual(merged.map(e => [e.id, e.title]), [["a", "own"], ["b", "b"]]);
  assert.deepEqual(mergeEventLists([undefined, undefined]), []);
});

test("an event belongs to the day it starts on, in local time, for both views", () => {
  const events = [ev("late", at(2026, 12, 31, 23, 30), at(2027, 1, 1, 0, 30)), ev("early", at(2027, 1, 1, 0, 15), at(2027, 1, 1, 1)), ev("noon", at(2026, 12, 16, 12), at(2026, 12, 16, 13))];
  assert.deepEqual(eventsStartingOn(events, new Date(2026, 11, 31)).map(e => e.id), ["late"]);
  assert.deepEqual(eventsStartingOn(events, new Date(2027, 0, 1)).map(e => e.id), ["early"]);
  assert.equal(sameDay(new Date(2026, 11, 16, 0, 1), new Date(2026, 11, 16, 23, 59)), true);
  assert.equal(sameDay(new Date(2026, 11, 16), new Date(2026, 11, 17)), false);
});

test("a day splits into all-day events and timed ones in start order, longer first on a tie", () => {
  const events = [
    ev("late", at(2026, 12, 16, 15), at(2026, 12, 16, 16)),
    ev("short", at(2026, 12, 16, 9), at(2026, 12, 16, 9, 30)),
    ev("long", at(2026, 12, 16, 9), at(2026, 12, 16, 11)),
    ev("holiday", at(2026, 12, 16, 0), at(2026, 12, 17, 0), { allDay: true }),
    ev("tomorrow", at(2026, 12, 17, 9), at(2026, 12, 17, 10)),
  ];
  const day = eventsOnDay(events, new Date(2026, 11, 16, 12));
  assert.deepEqual(day.allDay.map(e => e.id), ["holiday"]);
  assert.deepEqual(day.timed.map(e => e.id), ["long", "short", "late"]);
});

test("an event is coloured the same wherever it shows", () => {
  assert.equal(eventColor({ calendarColor: "#123456", completed: true, importance: "High" }), "#123456");
  assert.equal(eventColor({ completed: true, importance: "High" }), "#6b7280");
  assert.equal(eventColor({ importance: "Pareto" }), "#ef4444");
  assert.equal(eventColor({ importance: "Med-Low" }), "#3b82f6");
  assert.equal(eventColor({}), "#a855f7");
});

test("a time range reads like the calendar's: shared AM or PM said once, no range for an event with no length", () => {
  assert.equal(eventTimeRange({ start: at(2026, 12, 16, 12, 30), end: at(2026, 12, 16, 13) }), "12:30 – 1:00 PM");
  assert.equal(eventTimeRange({ start: at(2026, 12, 16, 11, 30), end: at(2026, 12, 16, 12, 30) }), "11:30 AM – 12:30 PM");
  assert.equal(eventTimeRange({ start: at(2026, 12, 16, 17, 5), end: at(2026, 12, 16, 17, 5) }), "5:05 PM");
});

test("both views read the same cached lists and refresh them on the same rules", () => {
  assert.deepEqual(calendarEventsFreshness, { staleTime: 30_000, refetchOnWindowFocus: true, refetchInterval: 300_000, refetchIntervalInBackground: false });
  const dashboard = read("../pages/dashboard.tsx"), calendar = read("../pages/calendar.tsx"), hook = read("../hooks/use-day-calendar-events.ts");
  assert.ok(dashboard.includes("useDayCalendarEvents(today)") && dashboard.includes("eventsOnDay(safeCalendarEvents, today)") && dashboard.includes("eventColor(event)"));
  assert.ok(!dashboard.includes("/api/google-calendar/events?year="), "the dashboard has no key of its own to drift");
  assert.ok(calendar.includes("calendarEventsKey(year, month)") && calendar.includes("mergeEventLists([events, prevData?.events, nextData?.events])") && calendar.includes("eventsStartingOn(events, date)"));
  assert.equal((calendar.match(/\.\.\.calendarEventsFreshness/g) ?? []).length, 3, "this month and both neighbours");
  assert.ok(hook.includes("...calendarEventsFreshness") && hook.includes("monthsAround(day)") && hook.includes("mergeEventLists([current, prev, next])"));
  assert.ok(!calendar.includes("function sameDay") && !calendar.includes("function eventColor"), "one copy of the rules");
  assert.ok(dashboard.includes("window.setInterval(() => setTick(Date.now()), 60_000)"), "the widget moves to the next day at midnight");
});

test("refreshing the quests refreshes the calendar's events too, so neither view keeps showing a quest's old time", async () => {
  const client = new QueryClient();
  const stop = syncCalendarWithTasks(client);
  try {
    client.setQueryData(["/api/tasks"], []);
    client.setQueryData(calendarEventsKey(2026, 11), { events: [] });
    client.setQueryData(calendarEventsKey(2027, 0), { events: [] });
    client.setQueryData(["/api/settings"], {});
    await client.invalidateQueries({ queryKey: ["/api/tasks"], refetchType: "none" });
    assert.equal(client.getQueryState(calendarEventsKey(2026, 11))?.isInvalidated, true);
    assert.equal(client.getQueryState(calendarEventsKey(2027, 0))?.isInvalidated, true);
    assert.equal(client.getQueryState(["/api/settings"])?.isInvalidated, false, "nothing else is touched");
    await client.resetQueries({ queryKey: ["/api/settings"] }).catch(() => {});
  } finally {
    stop();
  }
  const other = new QueryClient();
  other.setQueryData(calendarEventsKey(2026, 11), { events: [] });
  other.setQueryData(["/api/tasks"], []);
  await other.invalidateQueries({ queryKey: ["/api/tasks"], refetchType: "none" });
  assert.equal(other.getQueryState(calendarEventsKey(2026, 11))?.isInvalidated, false, "only where it is switched on");
  invalidateCalendarEvents(other);
  assert.equal(other.getQueryState(calendarEventsKey(2026, 11))?.isInvalidated, true);
  assert.ok(read("./queryClient.ts").trimEnd().endsWith("syncCalendarWithTasks(queryClient);"), "the app's client has it on");
});

test("overlapping events sit side by side: three at once get three columns, and the next free event is full width again", () => {
  const events = [
    ev("ramp", at(2026, 12, 16, 14), at(2026, 12, 16, 15)),
    ev("lift", at(2026, 12, 16, 14, 55), at(2026, 12, 16, 15, 55)),
    ev("tamir", at(2026, 12, 16, 15), at(2026, 12, 16, 16)),
    ev("gsm", at(2026, 12, 16, 15), at(2026, 12, 16, 15, 30)),
    ev("weekly", at(2026, 12, 16, 16, 5), at(2026, 12, 16, 17, 5)),
  ];
  const placed = overlapColumns(events);
  assert.deepEqual(placed.get("ramp"), { col: 0, cols: 3 });
  assert.deepEqual(placed.get("lift"), { col: 1, cols: 3 });
  assert.deepEqual(placed.get("tamir"), { col: 0, cols: 3 }, "takes the column the 2 PM meeting just freed");
  assert.deepEqual(placed.get("gsm"), { col: 2, cols: 3 });
  assert.deepEqual(placed.get("weekly"), { col: 0, cols: 1 }, "nothing else at that time");
});

test("an event ending as another starts does not overlap it, unless it is drawn taller than it lasts", () => {
  const back = [ev("a", at(2026, 12, 16, 18, 55), at(2026, 12, 16, 19, 15)), ev("b", at(2026, 12, 16, 19, 15), at(2026, 12, 16, 20))];
  assert.deepEqual([overlapColumns(back).get("a"), overlapColumns(back).get("b")], [{ col: 0, cols: 1 }, { col: 0, cols: 1 }]);
  const blip = [ev("x", at(2026, 12, 16, 9), at(2026, 12, 16, 9)), ev("y", at(2026, 12, 16, 9, 10), at(2026, 12, 16, 10))];
  assert.equal(overlapColumns(blip).get("y")!.cols, 1, "a zero-length event counts as a minute");
  assert.equal(overlapColumns(blip, 20).get("y")!.cols, 2, "but as 20 minutes when it is drawn 20 minutes tall");
});

test("the dashboard's schedule draws events on a time grid, overlapping ones in columns across the widget", () => {
  const dash = read("../pages/dashboard.tsx");
  assert.ok(dash.includes("const columns = overlapColumns(timed, SCHEDULE_MIN_EVENT_PX / SCHEDULE_PX_PER_MIN);"));
  assert.ok(dash.includes("left: `calc(${(col / cols) * 100}% + 3px)`, width: `calc(${100 / cols}% - 6px)`"), "side by side");
  assert.ok(dash.includes("top: start * SCHEDULE_PX_PER_MIN + 1, height"), "placed and sized by time");
  assert.ok(dash.includes("title={`${event.title}\\n${time}`}"), "a narrow, cut title is still readable on hover");
  assert.ok(!dash.includes("getEventsForHour"), "no longer stacked line by line under the hour it starts in");
});
