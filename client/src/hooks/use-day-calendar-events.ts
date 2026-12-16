import { useQueries } from "@tanstack/react-query";
import { calendarEventsFreshness, calendarEventsKey, mergeEventLists, monthsAround, type DayEvent } from "@/lib/calendar-day";

/** Every event that can fall on `day`, from the same cached month lists the Calendar page reads. */
export function useDayCalendarEvents<T extends DayEvent = DayEvent>(day: Date): { events: T[]; isLoading: boolean } {
  const months = monthsAround(day);
  const results = useQueries({
    queries: months.map(({ year, month }) => ({ queryKey: calendarEventsKey(year, month), ...calendarEventsFreshness })),
  });
  // The day's own month first, so its copy of an event wins.
  const [prev, current, next] = results.map(result => (result.data as { events?: T[] } | undefined)?.events);
  return { events: mergeEventLists([current, prev, next]), isLoading: results[1].isLoading };
}
