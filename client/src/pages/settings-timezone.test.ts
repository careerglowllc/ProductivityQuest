import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { localDay } from "@shared/due-date-rollover";
import { detectTimeZone } from "@/lib/timezone";

const page = readFileSync(new URL("./settings-timezone.tsx", import.meta.url), "utf8");
const LISTED = Array.from(page.matchAll(/\{ value: "([^"]+)", label:/g), (m) => m[1]);
// What the browser reports, from a fresh process whose clock is set to the zone (the way a device's zone is set).
const reportedIn = (zone: string) => execFileSync(process.execPath, ["-e", "process.stdout.write(Intl.DateTimeFormat().resolvedOptions().timeZone)"], { env: { ...process.env, TZ: zone } }).toString();
const detectedIn = (zone: string) => detectTimeZone(LISTED, reportedIn(zone));

test("Auto-Detect picks the zone the device is set to, as the list names it", () => {
  assert.ok(LISTED.length >= 9 && LISTED.includes("America/Chicago"));
  for (const zone of LISTED) assert.equal(detectedIn(zone), zone, zone);
});

test("a zone the device reports by an older alias still selects its entry in the list", () => {
  assert.equal(detectTimeZone(LISTED, "Asia/Saigon"), "Asia/Ho_Chi_Minh", "what browsers report in Vietnam");
  assert.equal(detectTimeZone(LISTED, "US/Central"), "America/Chicago");
  assert.equal(detectTimeZone(LISTED, "Europe/London"), "Europe/London", "a zone not in the list is kept as reported");
  assert.equal(detectTimeZone(LISTED, "Not/AZone"), "Not/AZone", "and an unknown one does not throw");
});

test("a detected zone is one the app's day logic understands, so today is the device's today", () => {
  const now = new Date("2026-12-17T03:00:00Z"); // 9 PM Dec 16 in Chicago, 7 PM in Los Angeles
  assert.equal(localDay(now, detectedIn("America/Chicago")), "2026-12-16");
  assert.equal(localDay(now, detectedIn("America/Los_Angeles")), "2026-12-16");
  assert.equal(localDay(now, detectedIn("Asia/Ho_Chi_Minh")), "2026-12-17");
});

test("the Auto-Detect button selects the device's zone and offers Save only when it differs from the saved one", () => {
  assert.ok(page.includes("onClick={handleAutoDetect}") && page.includes("Auto-Detect"));
  const detect = page.slice(page.indexOf("const handleAutoDetect"), page.indexOf("const hasChanges"));
  assert.ok(detect.includes("const browserTimezone = detectTimeZone(TIMEZONES.map(tz => tz.value));") && detect.includes("setSelectedTimezone(browserTimezone);"));
  assert.ok(detect.includes("if (browserTimezone !== currentTimezone)"), "says what it found only when it is a change");
  assert.ok(page.includes("const hasChanges = selectedTimezone !== currentTimezone;") && page.includes("{hasChanges && ("), "Save shows for a change");
  assert.ok(page.includes("settings?.timezone || detectTimeZone(TIMEZONES.map(tz => tz.value))"), "with nothing saved, the device's zone is shown as current");
});

test("saving the zone stores it on the account, re-plans the day rollover and redraws the calendar", () => {
  assert.ok(page.includes('apiRequest("POST", "/api/settings/timezone", { timezone })'));
  assert.ok(page.includes('queryClient.invalidateQueries({ queryKey: ["/api/settings"] });') && page.includes("invalidateCalendarEvents(queryClient);"));
  const routes = readFileSync(new URL("../../../server/routes.ts", import.meta.url), "utf8");
  const route = routes.slice(routes.indexOf("app.post('/api/settings/timezone'"), routes.indexOf("// Task routes"));
  assert.ok(route.includes("if (!timezone || typeof timezone !== 'string')"), "only a zone name is accepted");
  assert.ok(route.includes("storage.updateUserSettings(userId, { timezone })") && route.includes("void rolloverScheduler.refresh();"));
});
