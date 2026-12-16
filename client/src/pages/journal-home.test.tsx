import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import JournalHomePage, { BODY_LOGS, MAIN_DESTINATIONS, QUICK_DESTINATIONS } from "./journal-home";
import { JournalHero } from "@/components/journal-ui";

const html = renderToStaticMarkup(createElement(Router, { ssrPath: "/journal", children: createElement(JournalHomePage) }));

test("the journal page has button links to the lifting, calorie and weight logs", () => {
  assert.deepEqual(BODY_LOGS.map((l) => [l.label, l.path]), [
    ["Weightlifting log", "/fitness/lifting"], ["Calorie log", "/fitness/calories"], ["Weight log", "/fitness/weight"],
  ]);
  const section = html.slice(html.indexOf('aria-label="Body logs"'));
  for (const { label, path } of BODY_LOGS) {
    assert.match(section, new RegExp(`<a[^>]*href="${path}"[^>]*>(?:(?!</a>).)*${label}`), label);
  }
});

test("Daily GLEW and the Command Center are the two main cards, side by side", () => {
  assert.deepEqual(MAIN_DESTINATIONS.map((d) => [d.title, d.path]), [["Daily GLEW", "/journal/daily-glew"], ["Command Center", "/command-center"]]);
  const main = html.slice(html.indexOf('aria-label="Journal sections"'), html.indexOf('aria-label="More journal spaces"'));
  assert.match(main, /aria-label="Journal sections" class="grid grid-cols-2 gap-2 sm:gap-4"/, "two columns, one row");
  assert.equal((main.match(/<a /g) ?? []).length, 2);
  assert.ok(main.includes("Daily GLEW") && main.includes("Command Center") && main.includes("Private strategy debriefs"), "with their descriptions");
});

test("the other spaces are small buttons that share one row underneath the two main cards", () => {
  assert.deepEqual(QUICK_DESTINATIONS.map((d) => d.title), ["Journal Essays", "Gratitude Journal", "Inspirational Quotes", "Sparks", "Reference Beliefs"]);
  const quick = html.slice(html.indexOf('aria-label="More journal spaces"'), html.indexOf('aria-label="Body logs"'));
  assert.match(quick, /aria-label="More journal spaces" class="[^"]*sm:grid-cols-5/, "all of them across in one row");
  for (const { title, path } of QUICK_DESTINATIONS) assert.match(quick, new RegExp(`<a[^>]*href="${path}"[^>]*>(?:(?!</a>).)*${title}`), title);
  assert.equal((quick.match(/<a /g) ?? []).length, 5);
  assert.ok(!quick.includes("sm:block"), "no descriptions: they are small buttons");
  assert.ok(html.indexOf('aria-label="Journal sections"') < html.indexOf('aria-label="More journal spaces"'), "below the main cards");
});

test("the weightlifting, calorie and weight log buttons are the row under that, and every destination is still linked", () => {
  assert.ok(html.indexOf('aria-label="More journal spaces"') < html.indexOf('aria-label="Body logs"'));
  for (const path of ["/journal/essays", "/journal/daily-glew", "/journal/gratitude", "/journal/sparks", "/journal/quotes", "/reference-beliefs", "/command-center"]) {
    assert.equal((html.match(new RegExp(`href="${path}"`, "g")) ?? []).length, 1, `${path} once`);
  }
});

test("Weekly Deep Planning is gone: no page, no links, no export, and old links land on the Command Center that holds its entry", async () => {
  const { existsSync, readFileSync } = await import("node:fs");
  assert.equal(existsSync(new URL("./journal-weekly-planning.tsx", import.meta.url)), false);
  assert.ok(!html.includes("weekly-planning") && !html.includes("Weekly Deep Planning"));
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const file of ["../components/journal-ui.tsx", "../components/nav-config.ts", "./more.tsx", "./journal.tsx", "./settings.tsx"]) {
    assert.ok(!/weekly-planning|WeeklyPlanning/.test(read(file)), file);
  }
  const app = read("../App.tsx");
  assert.ok(app.includes('<Route path="/journal/weekly-planning">{() => <Redirect to="/command-center" />}</Route>'));
  assert.ok(!app.includes("JournalWeeklyPlanningPage"));
});

test("each log button goes to a page that exists", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  for (const { path } of BODY_LOGS) assert.ok(app.includes(`<Route path="${path}"`), path);
});

test("on a phone the hero and every card are compact so all the links fit on one screen", () => {
  assert.match(html, /<h1[^>]*text-\[30px\][^>]*sm:text-\[51px\]/, "smaller title on phones, the full size from sm up");
  const nav = html.slice(html.indexOf('aria-label="Journal sections"'), html.indexOf('aria-label="More journal spaces"'));
  assert.equal((nav.match(/hidden [^"]*sm:block/g) ?? []).length, 4, "the labels and long descriptions of the two main cards are hidden on phones");
  assert.equal((nav.match(/hidden [^"]*sm:inline-flex/g) ?? []).length, 2, "so are the Open links");
  assert.match(html, /aria-label="More journal spaces" class="mt-2 grid grid-cols-3 /, "the small buttons wrap to two rows of three on a phone");
  const logs = html.slice(html.indexOf('aria-label="Body logs"'));
  assert.ok(logs.includes("grid grid-cols-3"), "the three log buttons share one row");
});

test("from sm up the cards and log buttons keep the full layout", () => {
  assert.ok(html.includes("sm:flex-col sm:items-stretch sm:gap-3 sm:p-6"), "section cards");
  assert.ok(html.includes("sm:h-11 sm:w-11"), "icons");
  assert.ok(html.includes("sm:text-[26px]"), "card titles");
  assert.ok(html.includes("sm:flex sm:flex-wrap sm:gap-3"), "log buttons wrap in a row");
  assert.ok(html.includes("sm:rounded-full"), "log buttons are pills");
});

test("other journal pages keep the full-size hero", () => {
  const other = renderToStaticMarkup(createElement(JournalHero, { eyebrow: "E", title: "T", copy: "C" }));
  assert.match(other, /<h1[^>]*text-\[42px\]/);
  assert.doesNotMatch(other, /text-\[30px\]/);
});
