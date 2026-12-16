import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { RankingLoader } from "./ranking-loader";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the ranking loader is a spinning wheel with a status line and placeholder rows, announced politely", () => {
  const html = renderToStaticMarkup(<RankingLoader />);
  assert.ok(html.includes('role="status"') && html.includes('aria-live="polite"') && html.includes("Ranking your most important quests…"));
  assert.ok(html.includes("rank-loader-ring") && html.includes("rank-loader-orbit") && html.includes("Reading your quests"));
  assert.equal((html.match(/<i><\/i>/g) ?? []).length, 3 + 1, "three placeholder rows and the orbiting dot");
});

test("the dashboard shows it, instead of a static message, while the top quests are ranked", () => {
  const dash = read("../pages/dashboard.tsx");
  assert.ok(dash.includes('topFocus.status === "loading" ? (\n            <RankingLoader compact={isMobile} />'));
  const css = read("../index.css");
  assert.ok(css.includes("@keyframes rank-spin") && css.includes("@keyframes rank-shimmer"));
  assert.ok(/prefers-reduced-motion:reduce\) \{ \.rank-loader-ring\.inner/.test(css), "calmer for reduced motion");
});
