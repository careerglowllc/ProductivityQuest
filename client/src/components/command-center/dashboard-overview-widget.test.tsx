import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import type { CommandEntry, DayOverview } from "@shared/command-center";
import { OverviewSummary } from "./dashboard-overview-widget";

const entry = (date: string, category: CommandEntry["category"], northStar: string): CommandEntry => ({
  id: `${category}-${date}`, category, title: `${category} title`, date, notes: "", allocation: [], updatedAt: `${date}T12:00:00.000Z`,
  briefing: { northStar, principles: [], metrics: [], businesses: [], funnel: [], diagnostics: [] },
});
const render = (node: JSX.Element) => renderToStaticMarkup(<Router ssrPath="/">{node}</Router>);
const overview: DayOverview = { weights: { finance: 40, "mental-health": 40, fitness: 5, relationships: 15 }, goals: { finance: "Secure the promotion." }, updatedAt: "2026-12-16T12:00:00.000Z" };

test("the dashboard summary shows the newest date's overview and links to it", () => {
  const html = render(<OverviewSummary entries={[entry("2026-10-07", "finance", "Old goal"), entry("2026-12-16", "fitness", "Lift.")]} overview={overview} />);
  assert.ok(html.includes("December 16, 2026") && !html.includes("Old goal"));
  assert.ok(html.includes('href="/command-center?date=2026-12-16"') && html.includes("Full overview"));
  assert.ok(html.includes("Secure the promotion.") && html.includes("Lift.") && html.includes("40%"));
});

test("without entries there is no widget", () => {
  assert.equal(render(<OverviewSummary entries={[]} />), "");
});
