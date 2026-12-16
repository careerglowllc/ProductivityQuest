import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("Add to calendar and Sync place quests with the shared slot rules, in the account's time zone", () => {
  const routes = read("./routes.ts");
  const add = routes.slice(routes.indexOf('app.post("/api/tasks/add-to-calendar"'), routes.indexOf('"Failed to add tasks to calendar"'));
  assert.ok(add.includes("slotForCalendar({ scheduledTime: task.scheduledTime, dueDate: task.dueDate }, new Date(), account?.timezone)"));
  assert.ok(add.includes("if (movedEvents.length) await moveCalendarEvents(userId, movedEvents);"), "a moved slot moves its Google event too");
  const sync = routes.slice(routes.indexOf('app.post("/api/calendar/sync"'), routes.indexOf("googleCalendar.syncTasks(tasksToSync, user, storage)"));
  assert.ok(sync.includes("slotForCalendar({ scheduledTime: task.scheduledTime, dueDate: task.dueDate! }, new Date(), user.timezone)"));
});

test("changing a due date moves the slot by the account's clock, not by the UTC hour", () => {
  const routes = read("./routes.ts");
  assert.ok(routes.includes("slotForNewDueDate(existing.scheduledTime, existing.dueDate, updateData.dueDate as Date, account?.timezone)"));
});

test("no route treats every midnight-UTC slot as a raw due date any more: that is 6 PM in Chicago", () => {
  for (const file of ["./routes.ts", "./google-calendar.ts"]) {
    const source = read(file);
    assert.ok(!/getUTCHours\(\) === 0 && \w+\.getUTCMinutes\(\) === 0/.test(source), `${file} uses isRawDueDateCopy instead`);
  }
  assert.ok(read("./routes.ts").includes("if (isRawDueDateCopy(startTime, task.dueDate)) {"), "the calendar's safety net only fixes real copies");
  assert.ok(read("./google-calendar.ts").includes("if (isRawDueDateCopy(startTime, task.dueDate)) {"));
});

test("an event moved in Google Calendar gives the quest a due date on the day it is on where the account is", () => {
  const google = read("./google-calendar.ts");
  assert.ok(google.includes("dueDate: dueDateForInstant(eventStart, user.timezone),"));
  assert.ok(!google.includes("dueDate: eventStart"), "a raw instant would show on the next day after 6 PM in Chicago");
});
