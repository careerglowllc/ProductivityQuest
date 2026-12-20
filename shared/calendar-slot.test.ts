import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSlot, dueDateForCalendar, dueDateForInstant, isRawDueDateCopy, sameTimeOnDay, slotAfterRoll, slotDay, slotForCalendar, slotForNewDueDate } from "./calendar-slot";

const at = (iso: string) => new Date(iso);
const CHICAGO = "America/Chicago", LA = "America/Los_Angeles";
const DUE_16 = at("2026-12-16T00:00:00.000Z"); // the app's due date for Dec 16

test("the reported bug: a quest rolled from yesterday to today moves its calendar slot to today too, at the same time", () => {
  // Impedance Control: slotted 10:30 AM Dec 15 (Chicago), due Dec 15, rolled to Dec 16.
  const moved = slotAfterRoll(at("2026-12-15T16:30:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO)!;
  assert.equal(moved.toISOString(), "2026-12-16T16:30:00.000Z");
  assert.equal(slotDay(moved, CHICAGO), "2026-12-16", "it is on the day it is now due");
  // The same with the account still on Pacific time: 8:30 AM there, still Dec 16, and still Dec 16 seen from Chicago.
  const pacific = slotAfterRoll(at("2026-12-15T16:30:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, LA)!;
  assert.equal(pacific.toISOString(), "2026-12-16T16:30:00.000Z");
  assert.equal(slotDay(pacific, CHICAGO), "2026-12-16");
});

test("the rollover leaves a slot that is already on today or later, and fixes a raw due-date copy to the default time", () => {
  assert.equal(slotAfterRoll(at("2026-12-16T20:00:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO), null, "moved to today already");
  assert.equal(slotAfterRoll(at("2026-12-18T15:00:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO), null, "planned for later");
  assert.equal(slotAfterRoll(null, at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO), null, "not on the calendar");
  assert.equal(slotAfterRoll(at("2026-12-15T00:00:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO)!.toISOString(), "2026-12-16T17:00:00.000Z");
  // 9 PM Dec 15 in Chicago is already Dec 16 in UTC: it is still yesterday there, so it moves.
  assert.equal(slotAfterRoll(at("2026-12-16T03:00:00.000Z"), at("2026-12-15T00:00:00.000Z"), DUE_16, CHICAGO)!.toISOString(), "2026-12-17T03:00:00.000Z");
});

test("adding to the calendar puts a slot left on a passed day onto the due day, and keeps any slot that is still ahead", () => {
  const now = at("2026-12-16T20:00:00.000Z"); // 2 PM Dec 16 in Chicago
  assert.equal(slotForCalendar({ scheduledTime: at("2026-12-15T17:00:00.000Z"), dueDate: DUE_16 }, now, CHICAGO).toISOString(), "2026-12-16T17:00:00.000Z", "K114: yesterday 11 AM → today 11 AM");
  assert.equal(slotForCalendar({ scheduledTime: null, dueDate: DUE_16 }, now, CHICAGO).toISOString(), "2026-12-16T17:00:00.000Z", "no slot: the due day's default");
  assert.equal(slotForCalendar({ scheduledTime: DUE_16, dueDate: DUE_16 }, now, CHICAGO).toISOString(), "2026-12-16T17:00:00.000Z", "a raw due-date copy");
  assert.equal(slotForCalendar({ scheduledTime: at("2026-12-17T15:00:00.000Z"), dueDate: DUE_16 }, now, CHICAGO).toISOString(), "2026-12-17T15:00:00.000Z", "dragged to a later day");
  // Planned the day before the deadline while it is still that day: kept, it is not left behind.
  const dayBefore = at("2026-12-15T15:00:00.000Z");
  assert.equal(slotForCalendar({ scheduledTime: dayBefore, dueDate: DUE_16 }, at("2026-12-15T14:00:00.000Z"), CHICAGO).toISOString(), dayBefore.toISOString());
});

test("6 PM in Chicago is midnight UTC: a slot chosen there stays on its day instead of jumping to the next morning", () => {
  const sixPm = at("2026-12-17T00:00:00.000Z"); // 6 PM Dec 16 in Chicago, the Cardio/Boxing slot
  assert.equal(isRawDueDateCopy(sixPm, DUE_16), false);
  assert.equal(slotDay(sixPm, CHICAGO), "2026-12-16");
  assert.equal(slotForCalendar({ scheduledTime: sixPm, dueDate: DUE_16 }, at("2026-12-16T20:00:00.000Z"), CHICAGO).toISOString(), sixPm.toISOString());
  assert.equal(isRawDueDateCopy(DUE_16, DUE_16), true);
  assert.equal(isRawDueDateCopy(at("2026-12-16T17:00:00.000Z"), at("2026-12-16T17:00:00.000Z")), false, "only midnight UTC can be a copied due date");
  assert.equal(defaultSlot(DUE_16).toISOString(), "2026-12-16T17:00:00.000Z");
});

test("changing a due date moves the slot to the new day at the same clock time where the account is", () => {
  // 6 PM Dec 16 Chicago, due moved to Dec 18: 6 PM Dec 18 Chicago. Keeping the UTC hour would land on 6 PM Dec 17.
  assert.equal(slotForNewDueDate(at("2026-12-17T00:00:00.000Z"), DUE_16, at("2026-12-18T00:00:00.000Z"), CHICAGO)!.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.equal(slotForNewDueDate(at("2026-12-16T17:00:00.000Z"), DUE_16, at("2026-12-18T00:00:00.000Z"), CHICAGO)!.toISOString(), "2026-12-18T17:00:00.000Z");
  assert.equal(slotForNewDueDate(at("2026-12-18T17:00:00.000Z"), DUE_16, at("2026-12-18T00:00:00.000Z"), CHICAGO), null, "already on that day");
  assert.equal(slotForNewDueDate(DUE_16, DUE_16, at("2026-12-18T00:00:00.000Z"), CHICAGO)!.toISOString(), "2026-12-18T17:00:00.000Z", "a raw copy gets the default time");
  assert.equal(slotForNewDueDate(null, DUE_16, at("2026-12-18T00:00:00.000Z"), CHICAGO), null);
});

test("the same clock time is kept across a daylight saving change", () => {
  // 9 AM Mar 7 in Chicago (CST, UTC-6) to Mar 9 (CDT, UTC-5) is still 9 AM.
  const moved = sameTimeOnDay(at("2026-03-07T15:00:00.000Z"), "2026-03-09", CHICAGO);
  assert.equal(moved.toISOString(), "2026-03-09T14:00:00.000Z");
  assert.equal(sameTimeOnDay(at("2026-11-02T14:30:00.000Z"), "2026-10-30", CHICAGO).toISOString(), "2026-10-30T13:30:00.000Z", "and back");
  assert.equal(sameTimeOnDay(at("2026-12-15T16:30:00.000Z"), "2026-12-16", "Asia/Ho_Chi_Minh").toISOString(), "2026-12-16T16:30:00.000Z");
});

test("an event moved in Google Calendar sets the due date to the day it is on where the account is", () => {
  const sevenPm = at("2026-12-17T01:00:00.000Z"); // 7 PM Dec 16 in Chicago
  assert.equal(dueDateForInstant(sevenPm, CHICAGO).toISOString(), "2026-12-16T00:00:00.000Z");
  assert.equal(dueDateForInstant(sevenPm, "UTC").toISOString(), "2026-12-17T00:00:00.000Z");
});

test("an unknown or missing time zone counts as UTC instead of failing", () => {
  assert.equal(slotDay(at("2026-12-17T01:00:00.000Z"), "Not/AZone"), "2026-12-17");
  assert.equal(slotDay(at("2026-12-17T01:00:00.000Z"), null), "2026-12-17");
  assert.equal(sameTimeOnDay(at("2026-12-15T16:30:00.000Z"), "2026-12-16", "Not/AZone").toISOString(), "2026-12-16T16:30:00.000Z");
});

test("a quest with no due date and a start date that has come goes on today", () => {
  const now = at("2026-12-20T17:35:00.000Z"); // 11:35 AM Dec 20 in Chicago
  assert.equal(dueDateForCalendar({ dueDate: null, startDate: at("2026-11-29T00:00:00.000Z") }, now, CHICAGO)!.toISOString(), "2026-12-20T00:00:00.000Z");
  assert.equal(dueDateForCalendar({ dueDate: null, startDate: at("2026-12-20T00:00:00.000Z") }, now, CHICAGO)!.toISOString(), "2026-12-20T00:00:00.000Z", "starting today counts");
  assert.equal(dueDateForCalendar({ dueDate: at("2026-12-25T00:00:00.000Z"), startDate: at("2026-11-29T00:00:00.000Z") }, now, CHICAGO)!.toISOString(), "2026-12-25T00:00:00.000Z", "a due date is kept");
  assert.equal(dueDateForCalendar({ dueDate: null, startDate: at("2026-12-21T00:00:00.000Z") }, now, CHICAGO), null, "not started yet");
  assert.equal(dueDateForCalendar({ dueDate: null, startDate: null }, now, CHICAGO), null, "no start date");
});
