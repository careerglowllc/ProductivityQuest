import assert from "node:assert/strict";
import { test } from "node:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { calendarEventsKey, eventsOnDay, eventsStartingOn, mergeEventLists, type DayEvent } from "@/lib/calendar-day";
import { useDayCalendarEvents } from "./use-day-calendar-events";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const ev = (id: string, start: string, end: string, extra: Partial<DayEvent> = {}): DayEvent => ({ id, title: id, start, end, ...extra });

// What the dashboard's widget lists for a day, from a cache holding the months the server returned.
function widgetIds(lists: Record<string, DayEvent[]>, day: Date) {
  const client = new QueryClient();
  for (const [key, events] of Object.entries(lists)) {
    const [year, month] = key.split("-").map(Number);
    client.setQueryData(calendarEventsKey(year, month), { events });
  }
  let seen: DayEvent[] = [];
  const Probe = () => { seen = useDayCalendarEvents(day).events; return null; };
  renderToStaticMarkup(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
  const { allDay, timed } = eventsOnDay(seen, day);
  return { allDay: allDay.map(e => e.id), timed: timed.map(e => e.id) };
}

// What the Calendar page puts in that day's column: the same month lists merged, then the day's events.
function calendarIds(lists: Record<string, DayEvent[]>, day: Date) {
  const get = (year: number, month: number) => lists[`${year}-${month}`];
  const prev = new Date(day.getFullYear(), day.getMonth() - 1, 1), next = new Date(day.getFullYear(), day.getMonth() + 1, 1);
  const all = mergeEventLists([get(day.getFullYear(), day.getMonth()), get(prev.getFullYear(), prev.getMonth()), get(next.getFullYear(), next.getMonth())]);
  const onDay = eventsStartingOn(all, day);
  return { allDay: onDay.filter(e => e.allDay).map(e => e.id), timed: onDay.filter(e => !e.allDay).map(e => e.id) };
}

const dec16 = new Date(2026, 11, 16, 12);
const lists: Record<string, DayEvent[]> = {
  "2026-11": [
    ev("meet", at(2026, 12, 16, 12), at(2026, 12, 16, 13), { calendarColor: "#84d957" }),
    ev("ramp", at(2026, 12, 16, 14), at(2026, 12, 16, 15)),
    ev("holiday", at(2026, 12, 16, 0), at(2026, 12, 17, 0), { allDay: true }),
    ev("yesterday", at(2026, 12, 15, 11), at(2026, 12, 15, 12)),
  ],
  "2026-10": [ev("ramp", at(2026, 12, 16, 14), at(2026, 12, 16, 15), { title: "old copy" }), ev("nov", at(2026, 11, 30, 9), at(2026, 11, 30, 10))],
};

test("the dashboard widget lists exactly what the Calendar page shows for today", () => {
  const widget = widgetIds(lists, dec16), page = calendarIds(lists, dec16);
  assert.deepEqual(widget, page);
  assert.deepEqual(widget, { allDay: ["holiday"], timed: ["meet", "ramp"] });
});

test("an event the server filed under a neighbouring month still shows today in both", () => {
  // Late on Dec 31 in US time is already January in UTC, so the server puts it in January's list.
  const newYearsEve = new Date(2026, 11, 31, 12);
  const split: Record<string, DayEvent[]> = { "2026-11": [ev("lunch", at(2026, 12, 31, 12), at(2026, 12, 31, 13))], "2027-0": [ev("party", at(2026, 12, 31, 21), at(2027, 1, 1, 1))] };
  assert.deepEqual(widgetIds(split, newYearsEve).timed, ["lunch", "party"]);
  assert.deepEqual(calendarIds(split, newYearsEve), widgetIds(split, newYearsEve));
  const nextMorning = new Date(2027, 0, 1, 9);
  assert.deepEqual(widgetIds({ ...split, "2027-0": [...split["2027-0"], ev("brunch", at(2027, 1, 1, 10), at(2027, 1, 1, 11))] }, nextMorning).timed, ["brunch"]);
});

test("with nothing cached the widget is empty rather than failing, and other days' events are left out", () => {
  assert.deepEqual(widgetIds({}, dec16), { allDay: [], timed: [] });
  assert.deepEqual(widgetIds(lists, new Date(2026, 11, 20)).timed, []);
});
