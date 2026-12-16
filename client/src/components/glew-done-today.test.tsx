import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { GlewDoneTodayView, doneTodayLine } from "./glew-done-today";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const escaped = (text: string) => text.replace(/'/g, "&#x27;");

const withStorage = (stored: Record<string, string>, run: () => void) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (key: string) => stored[key] ?? null, setItem: () => {} } });
  try { run(); } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original); else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
};
const items = [
  { id: 1, title: "File the taxes", emoji: "🏛️", completedAt: new Date(2026, 11, 15, 16, 20).toISOString() },
  { id: 2, title: "Call Mom", completedAt: new Date(2026, 11, 15, 9, 5).toISOString() },
];

test("the card lists what was finished, with a count, and speaks to the day in GLEW's voice", () => {
  withStorage({}, () => {
    const html = renderToStaticMarkup(<GlewDoneTodayView items={items} />);
    assert.ok(html.includes('data-testid="glew-done-today"') && html.includes("Today&#x27;s accomplishments") && html.includes("finished."));
    assert.ok(html.includes("past 18 hours"), "says how far back it looks");
    assert.match(html, /data-testid="glew-done-count"[^>]*>2 quests done</);
    assert.ok(html.includes("🏛️ File the taxes") && html.includes("Call Mom"));
    assert.ok(html.indexOf("File the taxes") < html.indexOf("Call Mom"), "in the order given");
    assert.ok(html.includes('aria-expanded="true"') && html.includes(escaped(doneTodayLine(2))));
  });
});

test("it is collapsible, remembers being closed, and then shows only the heading and count", () => {
  withStorage({ glewDoneTodayOpen: "false" }, () => {
    const html = renderToStaticMarkup(<GlewDoneTodayView items={items} />);
    assert.ok(html.includes('aria-expanded="false"') && html.includes("2 quests done"));
    assert.ok(!html.includes("File the taxes") && !html.includes('id="glew-done-today-list"'));
  });
});

test("one quest reads as singular, and a day with nothing yet is gentle rather than empty", () => {
  withStorage({}, () => {
    assert.match(renderToStaticMarkup(<GlewDoneTodayView items={items.slice(0, 1)} />), />1 quest done</);
    const empty = renderToStaticMarkup(<GlewDoneTodayView items={[]} />);
    assert.match(empty, />0 quests done</);
    assert.ok(empty.includes(escaped(doneTodayLine(0))) && !empty.includes("<ul"));
  });
  assert.match(doneTodayLine(0), /past 18 hours/);
  assert.match(doneTodayLine(0), /day isn't over/);
  assert.notEqual(doneTodayLine(1), doneTodayLine(3));
  assert.notEqual(doneTodayLine(3), doneTodayLine(6));
});

test("while loading or after a failure it says so instead of claiming nothing was done", () => {
  withStorage({}, () => {
    const loading = renderToStaticMarkup(<GlewDoneTodayView items={[]} isLoading />);
    assert.ok(loading.includes("Gathering up your day") && !loading.includes("glew-done-count") && !loading.includes("Nothing checked off"));
    const failed = renderToStaticMarkup(<GlewDoneTodayView items={[]} isError />);
    assert.ok(failed.includes('role="alert"') && !failed.includes("glew-done-count") && !failed.includes("Nothing checked off"));
  });
});

test("the Daily GLEW page shows it between the category legend and the composer", () => {
  const page = read("../pages/journal-daily-gews.tsx");
  assert.ok(page.includes("<GlewDoneToday />"));
  assert.ok(page.indexOf("{/* Category legend") < page.indexOf("<GlewDoneToday />") && page.indexOf("<GlewDoneToday />") < page.indexOf("{/* Composer"));
});

test("it reads the last 18 hours fresh each time the page opens, from a stable point so the query is not re-keyed as time passes", () => {
  const hook = read("../hooks/use-completed-today.ts");
  assert.ok(hook.includes('refetchOnMount: "always"') && hook.includes('"/api/completed-tasks", { since }'));
  assert.ok(hook.includes("fetchSinceFor(now).toISOString()") && hook.includes("completedRecently("), "asks from midnight of the window's first day, then trims to 18 hours");
  assert.ok(!hook.includes("localDayBounds"), "no longer the calendar day");
});
