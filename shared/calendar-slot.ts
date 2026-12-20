// Where a quest sits on the calendar (its scheduledTime, the "slot") and how that follows its due date.
// Due dates are midnight UTC of the calendar day they mean (see due-date-rollover.ts); slots are real instants,
// so their day depends on the account's time zone.
import { dayOfDueDate, dueDateForDay, localDay } from "./due-date-rollover";

type When = Date | string;

function zoneOrUtc(timeZone?: string | null): string {
  if (!timeZone) return "UTC";
  try { new Intl.DateTimeFormat("en-US", { timeZone }); return timeZone; } catch { return "UTC"; }
}

function clockIn(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find(p => p.type === type)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"), at.getUTCMilliseconds());
}

/**
 * The due date a quest has when it goes on the calendar. One with no due date whose start date has come (it is today or earlier)
 * is put on today; one that has not started yet, or has no start date, stays off the calendar (null).
 */
export function dueDateForCalendar(task: { dueDate?: When | null; startDate?: When | null }, now: Date, timeZone?: string | null): Date | null {
  if (task.dueDate) return new Date(task.dueDate);
  const start = dayOfDueDate(task.startDate);
  const today = localDay(now, zoneOrUtc(timeZone));
  return start && start <= today ? dueDateForDay(today) : null;
}

/** The slot a quest gets on its due day when it has none: 17:00 UTC, morning across the US. */
export function defaultSlot(due: When): Date {
  const d = new Date(due);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 17, 0, 0));
}

/**
 * A slot that is just the raw due date copied over (older imports did this), not a time anyone picked.
 * Midnight UTC alone is not enough: that is 6 PM in Chicago and 4 PM in Los Angeles, a time people do choose.
 */
export function isRawDueDateCopy(slot: When | null | undefined, due: When | null | undefined): boolean {
  if (!slot || !due) return false;
  const at = new Date(slot);
  return at.getTime() === new Date(due).getTime() && at.getTime() === dueDateForDay(at.toISOString().slice(0, 10)).getTime();
}

/** The same clock time as `slot`, in the zone, on `day` ("YYYY-MM-DD"). */
export function sameTimeOnDay(slot: When, day: string, timeZone?: string | null): Date {
  const zone = zoneOrUtc(timeZone);
  const at = new Date(slot);
  const clock = new Date(clockIn(at, zone));
  const [y, m, d] = day.split("-").map(Number);
  const wanted = Date.UTC(y, m - 1, d, clock.getUTCHours(), clock.getUTCMinutes(), clock.getUTCSeconds(), clock.getUTCMilliseconds());
  // Start from that clock reading as if it were UTC and correct by the zone's offset; twice covers a clock change in between.
  let guess = wanted;
  for (let i = 0; i < 2; i++) guess += wanted - clockIn(new Date(guess), zone);
  return new Date(guess);
}

/** The calendar day a slot is on, in the zone. */
export const slotDay = (slot: When, timeZone?: string | null) => localDay(new Date(slot), zoneOrUtc(timeZone));

/** A due date for the day an instant falls on in the zone (an event moved in Google Calendar). */
export const dueDateForInstant = (at: When, timeZone?: string | null) => dueDateForDay(slotDay(at, timeZone));

/**
 * Where a quest goes when it is put on the calendar (Add to calendar, Sync): the slot it already has, unless it has none,
 * or it is a raw due-date copy, or it was left behind on a day that has passed before the day the quest is now due.
 */
export function slotForCalendar(task: { scheduledTime?: When | null; dueDate: When }, now: Date, timeZone?: string | null): Date {
  const { scheduledTime: slot, dueDate: due } = task;
  if (!slot || isRawDueDateCopy(slot, due)) return defaultSlot(due);
  const day = slotDay(slot, timeZone), dueDay = dayOfDueDate(due)!;
  if (day < localDay(now, zoneOrUtc(timeZone)) && day < dueDay) return sameTimeOnDay(slot, dueDay, timeZone);
  return new Date(slot);
}

/** The slot after the rollover moves an overdue quest to today: it comes along when it was on a day that has passed. Null leaves it. */
export function slotAfterRoll(slot: When | null | undefined, oldDue: When | null | undefined, today: Date, timeZone?: string | null): Date | null {
  if (!slot) return null;
  if (isRawDueDateCopy(slot, oldDue)) return defaultSlot(today);
  const day = dayOfDueDate(today)!;
  return slotDay(slot, timeZone) < day ? sameTimeOnDay(slot, day, timeZone) : null;
}

/** The slot after someone changes a quest's due date: it moves to the new day, at the same clock time. Null leaves it. */
export function slotForNewDueDate(slot: When | null | undefined, oldDue: When | null | undefined, newDue: When, timeZone?: string | null): Date | null {
  if (!slot) return null;
  const day = dayOfDueDate(newDue)!;
  if (isRawDueDateCopy(slot, oldDue)) return dayOfDueDate(oldDue) === day ? null : defaultSlot(newDue);
  return slotDay(slot, timeZone) === day ? null : sameTimeOnDay(slot, day, timeZone);
}
