import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { ITEMS } = createRequire(import.meta.url)("../remove-northwest-registered-agent.cjs") as { ITEMS: string[] };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("both Northwest Registered Agent expenses are named exactly, so nothing else is removed", () => {
  assert.deepEqual(ITEMS, [
    "CareerGlow Northwest Registered Agent CA Annual Filing",
    "CareerGlow Northwest Registered Agent Renewal",
  ]);
});

test("the script backs the rows up first, matches by exact name, and can put them back", () => {
  const script = read("../remove-northwest-registered-agent.cjs");
  assert.ok(script.indexOf("fs.writeFileSync(file") < script.indexOf("DELETE FROM financial_items"), "backup before delete");
  assert.ok(script.includes("AND item = ANY(${ITEMS})") && !script.includes("ILIKE"));
  assert.ok(script.includes("--undo"));
});

test("they are gone from the seed data and nothing else in the app creates them", () => {
  const seed = read("../seed-finances.cjs");
  for (const name of ITEMS) assert.ok(!seed.includes(name), name);
  assert.ok(seed.includes('item: "GitHub Copilot Max"') && seed.includes('item: "CG: AWS Testimonial Info Storage"'), "neighbouring rows stay");
  assert.ok(!read("../client/src/pages/finances.tsx").includes("Northwest Registered Agent"));
});
