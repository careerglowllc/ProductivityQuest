import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { commandImportSchema, type CommandBriefing, type CommandEntry } from "@shared/command-center";
import { StrategyBriefing } from "./briefing";

const full: CommandBriefing = {
  northStar: "Focus", objective: "Decide well", principles: ["Nothing new enters Resolve until something exits."], metrics: [],
  businesses: [{ name: "Example", role: "Core", status: "Protect", thesis: "Keep it", pros: ["Stable"], cons: ["Slow"], actions: ["Measure"], decision: "Continue" }],
  creativeSprint: { budget: "Small", deliverables: ["A"], concepts: ["B"], avoid: [] },
  funnel: ["Visit", "Signup"], diagnostics: [{ signal: "Weak hook", interpretation: "Creative problem." }],
  delegation: { own: ["A"], delegate: ["B"], learn: ["C"], screening: ["D"] },
  capitalLadder: ["One", "Two"], compoundCycle: ["A", "B", "C"], success: ["Done"],
};
const { creativeSprint: _s, delegation: _d, capitalLadder: _l, compoundCycle: _c, success: _o, ...trimmed } = full;
const entry = (briefing: CommandBriefing): CommandEntry => ({
  id: "finance-2026-12-16", category: "finance", title: "Strategy", date: "2026-12-16", notes: "", allocation: [], updatedAt: "2026-12-16T00:00:00.000Z", briefing,
});
const render = (briefing: CommandBriefing) => renderToStaticMarkup(<StrategyBriefing briefing={briefing} entry={entry(briefing)} onEdit={() => {}} />);
const numbers = (html: string) => Array.from(html.matchAll(/class="cc-section-number">([^<]+)</g), (m) => m[1]);

test("a full briefing shows every section, numbered 01 to 09 in order", () => {
  const html = render(full);
  for (const title of ["Operating principles", "Venture command map", "Creative sprint", "Conversion pathway", "Signal → response", "Founder’s responsibility matrix", "Capital ladder", "Compounding loop", "Definition of success"]) {
    assert.ok(html.includes(title), title);
  }
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03", "04", "05", "06", "07", "08", "09"]);
  for (const label of ["Creative", "Delegation", "Capital", "Success"]) assert.ok(html.includes(`>${label}</button>`), `${label} jump link`);
});

test("a briefing without the creative sprint, responsibility matrix, capital ladder, compounding loop and success shows none of them", () => {
  const html = render(trimmed);
  for (const title of ["Creative sprint", "Founder’s responsibility matrix", "Capital ladder", "Compounding loop", "Definition of success"]) {
    assert.ok(!html.includes(title), `${title} is left out`);
  }
  for (const title of ["Operating principles", "Venture command map", "Conversion pathway", "Signal → response"]) assert.ok(html.includes(title), `${title} stays`);
  for (const label of ["Creative", "Delegation", "Capital", "Success"]) assert.ok(!html.includes(`>${label}</button>`), `${label} jump link is left out`);
  assert.deepEqual(numbers(html).filter((n) => /^\d+$/.test(n)), ["01", "02", "03", "04"], "numbered with no gap where sections were left out");
});

test("empty lists count as left out too, and one of the capital pair can stand alone", () => {
  const html = render({ ...full, creativeSprint: undefined, delegation: undefined, success: [], capitalLadder: [], compoundCycle: ["A", "B"] });
  assert.ok(!html.includes("Capital ladder") && !html.includes("Definition of success") && html.includes("Compounding loop"));
  assert.ok(html.includes(">Capital</button>"), "the jump link still points at the loop");
});

test("an imported briefing may leave those sections out", () => {
  const body = { format: "command-center/v1", ownerEmail: "owner@example.test", entry: { ...entry(trimmed as CommandBriefing), updatedAt: undefined } };
  assert.equal(commandImportSchema.safeParse(body).success, true);
  assert.equal(commandImportSchema.safeParse({ ...body, entry: { ...body.entry, briefing: { ...trimmed, funnel: undefined } } }).success, false, "the sections that stay are still required");
});
