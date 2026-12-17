import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALORIE_STORAGE_KEY } from "@/lib/calorie-log";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const box = read("components/fitness/session-panel.tsx");
const lifting = read("pages/fitness-lifting.tsx");
const goals = read("components/fitness/daily-goals.tsx");
const calories = read("pages/fitness-calories.tsx");
const routes = readFileSync(new URL("../../../../server/routes.ts", import.meta.url), "utf8");

test("the entry box is a chat-style text area with a send button and no microphone, and each message goes with the day so far", () => {
  assert.ok(box.includes("<textarea"));
  assert.ok(box.includes('aria-label="Send to AI"'));
  assert.ok(!/Mic|voice typing|speech|dictat|microphone/i.test(box), "typed text only: no microphone, voice typing or dictation hints");
  assert.ok(!read("lib/fitness-entry.ts").includes("joinTranscript"));
  assert.ok(box.includes("requestSessionUpdate(kind, message, current, localToday(), plan, pictures)"), "the AI is given the day so far and the routine");
  assert.ok(box.includes("applyUpdate(kind, current, result, message"));
});

test("Enter sends the message on every device (Shift+Enter is a new line), and a phone keyboard shows a Send key", () => {
  assert.ok(box.includes('e.key === "Enter" && !e.shiftKey'));
  assert.ok(!box.includes("isMobile"), "no special case for phones");
  assert.ok(box.includes('enterKeyHint="send"'));
});

test("on a phone the calories page shows the title, the thin today row, the entry box and then the Stats widget, before anything else", () => {
  const page = calories;
  const strip = page.indexOf("{isMobile && <TodayStrip");
  const panel = page.indexOf("{isMobile && panel}");
  const stats = page.indexOf("{isMobile && statsWidget}");
  const cards = page.indexOf("{!isMobile && (");
  const desktopPanel = page.indexOf("{!isMobile && panel}");
  assert.ok(page.indexOf("<h1") < strip, "the row comes right after the title");
  assert.ok(strip > 0 && strip < panel && panel < stats && stats < cards && cards < desktopPanel, "row, entry box, Stats, then the desktop layout");
  assert.ok(page.includes("compact={isMobile}"), "the entry box is compact on a phone");
  assert.ok(page.includes("draft !== null && draft.date === today"), "the row shows when today's log is still open");
  assert.ok(page.includes("{!isMobile && <p className=\"text-slate-400 italic text-sm\">"), "the long subtitle is left out on a phone");
});

test("the lifting page runs title, entry box, Stats, progression, Logged with AI, your routine, then the collapsed sections", () => {
  const order = ["<h1", "{panel}", "{statsWidget}", "{/* Progression chart */}", 'data-testid="recent-loggings"', "<RoutineEditor", 'testId="session-volume"', 'testId="current-bests"', 'testId="full-log"'];
  const at = order.map((marker) => lifting.indexOf(marker));
  assert.ok(at.every((i) => i > 0), "every part is there");
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in that order");
  assert.ok(!lifting.includes("TodayStrip") && !lifting.includes("WORKOUT_TABS") && !lifting.includes("Sessions Logged"), "no thin row, no Push / Pull / Legs tabs, no count cards");
  assert.ok(!lifting.includes("{isMobile && panel}") && !lifting.includes("{!isMobile && panel}"), "the same order on a phone and on a desktop");
  assert.ok(lifting.includes("compact={isMobile}"));
  assert.ok(lifting.includes("{!isMobile && <p className=\"text-slate-400 italic text-sm\">"), "the long subtitle is left out on a phone");
});

test("the Stats widget on the lifting page shows what was done today", () => {
  assert.ok(lifting.includes("rows: todayLiftRows(previewEntries, today)") && lifting.includes("todayLog={todayLog}"));
  assert.ok(lifting.includes("draft !== null && draft.date === today"), "the dot shows while today's log is still open");
});

test("Session Volume, Current Bests and the Full Workout Log are collapsed until tapped, and the Progression chart is not", () => {
  for (const id of ["session-volume", "current-bests", "full-log"]) {
    assert.ok(lifting.includes(`<CollapsibleSection\n          testId="${id}"`), `${id} is a collapsible section`);
  }
  const progression = lifting.slice(lifting.indexOf("{/* Progression chart */}"), lifting.indexOf('data-testid="recent-loggings"'));
  assert.ok(!progression.includes("CollapsibleSection"), "the progression chart is always open");
  assert.equal((lifting.match(/<CollapsibleSection\n/g) ?? []).length, 3);
  const section = read("components/fitness/collapsible-section.tsx");
  assert.ok(section.includes("useState(false)") && section.includes("{open && <div"), "closed by default, and its content is only built when open");
  assert.ok(lifting.includes("[...entries].sort((a, b) => b.date.localeCompare(a.date))"), "the full log lists everything");
});

test("the row and the Stats widget follow the open day, so they change with every message", () => {
  assert.ok(lifting.includes("workoutLogWithDraft(entries, draft)") && lifting.includes("liftStripText(todayLift(previewEntries, today))") && lifting.includes("liftWeek(previewEntries, today)"));
  assert.ok(calories.includes("mealLogWithDraft(log, draft)") && calories.includes("mealStripText(todayStat)") && calories.includes("calorieWeek(previewLog, today, CALORIE_GOAL)"));
  assert.ok(calories.includes("todayStat.calories / CALORIE_GOAL"), "the hairline fills toward the calorie goal");
});

test("the lifting page has a routine section, and gives the AI the plan", () => {
  assert.ok(lifting.includes("useRoutine()") && lifting.includes("planFromRoutine(routine)"));
  assert.ok(lifting.includes("<RoutineEditor routine={routine} onSave={saveRoutineState} />"));
  assert.ok(lifting.includes("plan={plan}"), "the entry box gets the plan, so the AI and the plan check use it");
});

test("the progression chart, the session volume chart and the current bests only use lifts in the routine", () => {
  assert.ok(lifting.includes("routineEntries(entries, plan)"));
  const charts = lifting.slice(lifting.indexOf("const sessions = useMemo"), lifting.indexOf("const fullLogSorted"));
  assert.ok(charts.includes("sessionSummaries(liftEntries)"), "session volume");
  assert.ok(charts.includes("new Set(liftEntries.map((e) => e.exercise))"), "the exercise list");
  assert.ok(charts.includes("for (const e of liftEntries)") && charts.includes("liftEntries.find((e) => e.exercise === selectedExercise"), "progression");
  assert.ok(charts.indexOf("const bestsByType") > 0 && charts.slice(charts.indexOf("const bestsByType")).includes("for (const e of liftEntries)"), "current bests");
  assert.ok(!/for \(const e of entries\)/.test(charts), "no chart reads every logged row");
  assert.ok(lifting.includes("fullLogSorted = useMemo") && lifting.slice(lifting.indexOf("const fullLogSorted")).startsWith("const fullLogSorted = useMemo(\n    () => [...entries]"), "the full log still lists everything");
});

test("the page says when charts are limited to the routine, when no routine is set, and which lifts are left out", () => {
  assert.ok(lifting.includes('data-testid="routine-hint"') && lifting.includes("Set up your routine below"));
  assert.ok(lifting.includes('data-testid="outside-routine"') && lifting.includes("not in your routine and left out of the charts"));
  assert.ok(lifting.includes("Counts only lifts in your routine."));
  assert.ok(lifting.includes("None of the lifts in your routine are logged yet."));
});

test("the desktop calories layout keeps the count cards above the entry box, with the Logged-with-AI list straight after the box and its goals widget", () => {
  assert.ok(calories.includes("Days Logged"));
  assert.ok(calories.indexOf("{!isMobile && panel}") < calories.indexOf('data-testid="recent-meals"'));
  assert.ok(!calories.includes("goalsWidget") && !calories.includes('"-mt-4"'), "no separate widget element; the goals come with the box");
});

test("the Calories page's goals widget is handed to the entry box, so it sits right under it, holds the open day's controls, and follows the day being logged", () => {
  const phone = ["{isMobile && panel}", "{isMobile && statsWidget}"].map((marker) => calories.indexOf(marker));
  assert.ok(phone.every((i) => i > 0) && phone[0] < phone[1], "box with its goals, then Stats");
  assert.ok(/<FitnessSessionPanel[^]*?below=\{\(parts, updating\) => <DailyGoals day=\{previewLog\.find\(\(d\) => d\.date === \(draft\?\.date \?\? today\)\)\} today=\{today\} parts=\{parts\} updating=\{updating\} \/>\}/.test(calories), "the day being logged, from the log plus the open day");
  assert.ok(calories.includes("previewLog = useMemo(() => mealLogWithDraft(log, draft), [log, draft])"));
  assert.ok(calories.includes('"vitaminC", "vitaminA", "vitaminD"] as NutrientKey[]'), "vitamin D can be charted over time too");
  assert.ok(box.includes("{below?.(parts, updating)}") && box.indexOf("</section>") < box.indexOf("{below?.(parts, updating)}"), "drawn straight after the box");
  assert.ok(!box.includes("session-summary") && !box.includes("draftTitle"), "no summary box in the panel for either kind of day");
  assert.ok(!box.includes("Today's food") && !box.includes("Total so far"));
});

test("the Lifting page's bests widget is handed to the entry box, so it sits right under it and holds the open day's controls", () => {
  assert.ok(/<FitnessSessionPanel\s+kind="workout"[^]*?below=\{\(parts, updating\) => <LiftBests entries=\{entries\} today=\{today\} parts=\{parts\} updating=\{updating\} \/>\}/.test(lifting), "from every logged row, so the bests include lifts outside the routine");
  const order = ["<h1", "{panel}", "{statsWidget}", "{/* Progression chart */}"].map((marker) => lifting.indexOf(marker));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], "title, box with its bests, Stats, then Progression");
  assert.ok(lifting.includes('import { LiftBests } from "@/components/fitness/lift-bests"'));
  const widget = read("components/fitness/lift-bests.tsx");
  assert.ok(widget.includes("liftCards({") && widget.includes("parts?.actions") && widget.includes("parts?.planLine") && widget.includes("parts?.onRemove(index)"));
});

test("the Calories box offers the camera and the photo library, and the Lifting box does not", () => {
  assert.ok(/<FitnessSessionPanel[^]*?\n\s+photos\n/.test(calories), "photos are on for food");
  assert.ok(!/<FitnessSessionPanel[^]*?\n\s+photos\n/.test(lifting));
  assert.ok(box.includes('accept="image/*" capture="environment"'), "the camera button opens the camera on a phone");
  assert.ok(box.includes('accept="image/*" multiple'), "the attach button opens the library");
  assert.ok(box.includes('data-testid="take-photo"') && box.includes('aria-label="Take a photo"'));
  assert.ok(box.includes('data-testid="attach-photo"') && box.includes('aria-label="Attach a photo"'));
  assert.ok(box.includes("photoFromFile(file)"), "pictures are shrunk on the device before they are sent");
  assert.ok(box.includes('dispatch({ type: "add", id: newLogId("msg"), text: message, photos: attached.map((p) => p.url) })'));
  assert.ok(box.includes("attached.length > 0 ? PHOTO_ONLY_TEXT[kind]"), "a photo on its own can be sent");
  assert.ok(box.includes('data-testid="attached-photos"') && box.includes('aria-label="Remove this photo"'));
  const plist = readFileSync(new URL("../../../../ios/App/App/Info.plist", import.meta.url), "utf8");
  assert.ok(plist.includes("NSCameraUsageDescription") && plist.includes("NSPhotoLibraryUsageDescription"), "iOS asks for the camera and the library with a reason");
});

test("Enter sends at once: the box clears and is never disabled, and the text goes into a queue instead of waiting for the AI", () => {
  const submit = box.slice(box.indexOf("function submit()"), box.indexOf("// Pictures taken with the camera"));
  assert.ok(submit.includes('dispatch({ type: "add"') && submit.includes('setText("")'), "added to the queue and the box emptied");
  assert.ok(!submit.includes("await") && !submit.includes("requestSessionUpdate"), "sending the text does not wait for the AI");
  assert.ok(submit.includes("!canAdd(queue)"), "only a long backlog holds a message back");
  const textarea = box.slice(box.indexOf("<textarea"), box.indexOf("/>", box.indexOf("<textarea")));
  assert.ok(!textarea.includes("disabled"), "the box can be typed in while earlier messages are going in");
  assert.ok(box.includes('if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }'));
  assert.ok(box.includes("<PendingMessages queue={queue}"), "what was sent but is not in the day yet is shown under the box");
});

test("queued messages go in one at a time, each built on the day as it is when its turn comes, and every answer is saved straight away", () => {
  const effect = box.slice(box.indexOf("// Sends the next waiting message"), box.indexOf("// Leaving or reloading"));
  assert.ok(effect.includes("const next = nextToSend(queue)") && effect.includes('dispatch({ type: "start", id: next.id })'));
  assert.ok(effect.includes("readDraft: () => draftRef.current") && box.includes("draftRef.current = draft;"), "the latest day, not the one from when the text was typed");
  assert.ok(effect.includes("requestSessionUpdate(kind, message, current, localToday(), plan, pictures)"), "the AI is given the day so far, the routine and any photos");
  assert.ok(effect.includes("commit: (updated) => { draftRef.current = updated; onDraftChange(updated); }"), "saved after each message, and the next one sees it");
  assert.ok(effect.includes('dispatch({ type: "done", id: next.id })') && effect.includes('dispatch({ type: "fail", id: next.id, error: outcome.error })'));
  assert.ok(box.includes("const locked = updating") && box.includes("const updating = isProcessing(queue)"), "the day is not edited by hand while a message is going in");
  assert.ok(box.includes('window.addEventListener("beforeunload", warn)'), "leaving with messages waiting asks first");
  const queueLib = read("lib/fitness-queue.ts");
  assert.ok(queueLib.includes("fitnessErrorMessage(e)") && queueLib.includes("update.changes.length === 0"), "a failed or empty answer is explained, not saved");
});

test("the Calories widget says Updating while a message is going in", () => {
  assert.ok(box.includes("{below?.(parts, updating)}"));
  assert.ok(calories.includes("below={(parts, updating) => <DailyGoals") && calories.includes("updating={updating}"));
});

test("the day has an End button, undo, discard, a date, removal of single items, and an automatic-save note", () => {
  assert.ok(box.includes('data-testid="end-session"') && box.includes("onEnd(draft)"));
  assert.ok(box.includes("endButtonLabel(kind, draft, today"));
  assert.ok(box.includes('data-testid="undo-entry"') && box.includes("Undo last entry"));
  assert.ok(box.includes('data-testid="discard-session"') && box.includes("window.confirm("));
  assert.ok(box.includes('aria-label="Day this belongs to"') && box.includes("max={today}"));
  assert.ok(box.includes("removeDraftItem(kind, draft, index, new Date())"));
  assert.ok(box.includes("Saved automatically at"));
  assert.ok(goals.includes("best estimates, not measurements"), "meal numbers are labelled as estimates");
  assert.ok(box.includes("draftHasContent(kind, draft)"), "an empty day cannot be ended");
});

test("the lifting page keeps the open day, saves it after every change, and ends it into that day's rows", () => {
  assert.ok(/<FitnessSessionPanel\s+kind="workout"/.test(lifting));
  assert.ok(lifting.includes("const days = useOpenDays(workoutDays, (d) => isLeftoverWorkoutDraft(d, entries), entries);"), "the open day is kept, saved after every change and followed across devices by useOpenDays; a copy of an already ended day is dropped");
  assert.ok(lifting.includes("const updateDraft = (next: WorkoutDraft | null) => days.setOpen(next);"));
  assert.ok(lifting.includes("const saved = readStoredEntries();") && lifting.includes("if (saved) setEntries((current) => (JSON.stringify(current) === JSON.stringify(saved) ? current : saved))"), "days saved on another device come in after a sync, without redrawing when nothing changed, and never the sample rows");
  assert.ok(lifting.includes("finishWorkout(finished.summary)"));
  assert.ok(lifting.includes("addWorkoutEntries(removeWorkoutLogging(readStoredEntries() ?? entries, finished.id), workoutToLogEntries(workout, finished.id, new Date().toISOString()))"), "ending again replaces, never doubles, and builds on the latest stored log (or the page's own when storage was emptied, never the sample rows)");
  assert.ok(lifting.includes("days.close(finished);"), "ending closes that day, today's or an earlier one, so the next entry starts a new one");
  assert.ok(lifting.includes('<UnendedDays kind="workout" days={days.unended} onComplete={endWorkout} onDiscard={discardEarlier} />'), "an earlier day left open is offered to mark complete or discard");
  assert.ok(lifting.includes("days.restore(earlier)"), "discarding it can be undone");
  assert.ok(lifting.includes("workoutFromEntries(rows, logId)"), "a saved day can be opened again");
  assert.ok(lifting.includes("if (loadWorkoutDraft())"), "an open day is never overwritten by opening another");
  assert.ok(lifting.includes("newDraft(logId, new Date(), null, workout, true)"));
});

test("the lifting page lists saved days with edit and remove, and its charts include them", () => {
  assert.ok(lifting.includes('data-testid="recent-loggings"'));
  assert.ok(lifting.includes("reopen(l.logId)") && lifting.includes("Edit the workout logged for"));
  assert.ok(lifting.includes("removeWorkoutLogging(readStoredEntries() ?? entries, l.logId)"));
  assert.ok(lifting.includes('testId="session-volume"') && lifting.includes("sessionSummaries(liftEntries)"));
  assert.ok(lifting.includes("bestPerDay"), "two loggings of an exercise on a day are one point on the progression chart");
  assert.ok(lifting.includes('const STORAGE_KEY = "workout-ppl-log-v1"'), "stays under the synced workout- prefix");
  assert.ok(lifting.includes("localStorage.setItem(STORAGE_KEY, JSON.stringify(next))"));
});

test("the calorie page keeps the open day, and ending it writes one entry into that day's totals and marks the day complete", () => {
  assert.ok(/<FitnessSessionPanel\s+kind="meal"/.test(calories));
  assert.ok(calories.includes("const days = useOpenDays(mealDays, (d) => isLeftoverMealDraft(d, log), log);"), "the open day is kept and followed across devices by useOpenDays; a copy of an already ended day is dropped");
  assert.ok(calories.includes("addMealToDay(removeMealEverywhere(readStoredCalorieLog() ?? log, finished.id), meal, finished.id"), "ending again replaces, even on another date, and builds on the latest stored log (never the sample days)");
  assert.ok(calories.includes("const saved = readStoredCalorieLog();") && calories.includes("if (saved) setLog((current) => (JSON.stringify(current) === JSON.stringify(saved) ? current : saved))"), "days saved on another device come in after a sync, without redrawing when nothing changed, and never the sample days");
  assert.ok(calories.includes("dayComplete: true"));
  assert.ok(calories.includes("days.close(finished);"));
  assert.ok(calories.includes('<UnendedDays kind="meal" days={days.unended} onComplete={endDay} onDiscard={discardEarlier} />'));
  assert.ok(calories.includes("mealFromLogged(day, meal)") && calories.includes("if (loadMealDraft())"));
  assert.ok(calories.includes("reopen(m.id)") && calories.includes("Edit the food logged for"));
  assert.ok(calories.includes("removeMealFromDay(readStoredCalorieLog() ?? log, m.date, m.id)"));
  assert.ok(calories.includes("saveCalorieLog(next)"));
});

test("the calorie page's charts read the same log, so ended days show up", () => {
  assert.ok(calories.includes('data-testid="macro-chart"') && calories.includes('data-testid="nutrient-chart"'));
  assert.ok(calories.includes("aggregateNutrition(sortedLog, granularity)"), "every chart reads the same log, so new meals show up");
  assert.ok(calories.includes("dayFoodDetails("), "tables show meals logged with AI too");
  assert.ok(CALORIE_STORAGE_KEY.startsWith("calories-"), "stays under the synced calories- prefix");
});

test("the server registers the AI endpoint behind sign-in", () => {
  assert.ok(routes.includes("registerFitnessAi(app, requireAuth)"));
});

test("the full workout log shows each row's warm-up beside its working sets", () => {
  const log = lifting.slice(lifting.indexOf('testId="full-log"'));
  assert.ok(log.includes(">Working Sets</th>") && log.includes(">Warm-up</th>"));
  assert.ok(log.includes('data-testid="log-warmup"') && log.includes("{e.warmup ?? \"\"}"), "its own column on a wide screen");
  assert.ok(log.includes('data-testid="log-warmup-inline"'), "and under the sets on a phone");
});
