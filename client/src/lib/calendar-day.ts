// What the calendar shows on a day, shared by the Calendar page and the dashboard's Today's schedule so the two always agree.

export interface DayEvent {
  id: string; title: string; start: string; end: string;
  allDay?: boolean; completed?: boolean; importance?: string; calendarColor?: string; calendarName?: string; source?: string;
}

/** The cache key for one month's events; both views read the same cached lists. */
export const calendarEventsKey = (year: number, month: number) => [`/api/google-calendar/events?year=${year}&month=${month}`];

/**
 * How both views keep those lists fresh: events change from many places (quests, Google Calendar, other devices), so a list
 * older than 30 seconds is fetched again when a view opens or the tab is focused, and every 5 minutes while it is visible.
 */
export const calendarEventsFreshness = {
  staleTime: 30_000,
  refetchOnWindowFocus: true,
  refetchInterval: 5 * 60_000,
  refetchIntervalInBackground: false,
} as const;

/**
 * The months whose lists can hold events on `day`: its own and both neighbours. The server splits months by UTC, so an
 * evening on the last day of a month in the US is in the next month's list.
 */
export function monthsAround(day: Date): Array<{ year: number; month: number }> {
  return [-1, 0, 1].map(offset => {
    const d = new Date(day.getFullYear(), day.getMonth() + offset, 1);
    return { year: d.getFullYear(), month: d.getMonth() };
  });
}

/** Several months' lists as one, each event once; the first list's copy wins. */
export function mergeEventLists<T extends { id: string }>(lists: ReadonlyArray<readonly T[] | undefined>): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const list of lists) for (const event of list ?? []) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    merged.push(event);
  }
  return merged;
}

export function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** The events that start on `day`, in local time: what the calendar puts in that day's column. */
export function eventsStartingOn<T extends Pick<DayEvent, "start">>(events: readonly T[], day: Date): T[] {
  return events.filter(event => sameDay(new Date(event.start), day));
}

/** A day's events split as the calendar shows them: all-day ones, then timed ones by start time, longer first on a tie. */
export function eventsOnDay<T extends DayEvent>(events: readonly T[], day: Date): { allDay: T[]; timed: T[] } {
  const onDay = eventsStartingOn(events, day);
  const timed = onDay.filter(event => !event.allDay).sort((a, b) =>
    new Date(a.start).getTime() - new Date(b.start).getTime() || new Date(b.end).getTime() - new Date(a.end).getTime());
  return { allDay: onDay.filter(event => event.allDay), timed };
}

export function eventColor(event: Pick<DayEvent, "calendarColor" | "completed" | "importance">): string {
  if (event.calendarColor) return event.calendarColor;
  if (event.completed) return "#6b7280";
  switch (event.importance) {
    case "Pareto": case "High": return "#ef4444";
    case "Med-High": return "#f97316";
    case "Medium": return "#eab308";
    case "Med-Low": return "#3b82f6";
    case "Low": return "#22c55e";
    default: return "#a855f7";
  }
}

const clock = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });

/** "12:30 – 1:00 PM", or just the start when the event has no length. */
export function eventTimeRange(event: Pick<DayEvent, "start" | "end">): string {
  const start = new Date(event.start), end = new Date(event.end);
  if (!(end.getTime() > start.getTime())) return clock(start);
  const [from, to] = [clock(start), clock(end)];
  const sameHalf = from.slice(-2) === to.slice(-2);
  return `${sameHalf ? from.slice(0, -3) : from} – ${to}`;
}
