import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { ITEM, OLD_NAME } = createRequire(import.meta.url)("../rename-gas-expense-estimate.cjs") as {
  ITEM: { item: string; category: string; monthlyCost: number; recurType: string }; OLD_NAME: string;
};
const page = readFileSync(new URL("../client/src/pages/finances.tsx", import.meta.url), "utf8");
const listOf = (name: string) => Array.from(page.slice(page.indexOf(`const ${name} = [`), page.indexOf("];", page.indexOf(`const ${name} = [`))).matchAll(/"([^"]+)"/g), (m) => m[1]);

test("the gas expense is Gas Expense Estimate, $50 a month, billed monthly, stored in cents", () => {
  assert.equal(OLD_NAME, "Gas placeholder while in bay");
  assert.equal(ITEM.item, "Gas Expense Estimate");
  assert.equal(ITEM.monthlyCost, 5000);
  assert.equal(ITEM.recurType, "Monthly");
  assert.ok(listOf("RECUR_TYPES").includes(ITEM.recurType));
  assert.ok(listOf("CATEGORIES").includes(ITEM.category));
});

test("the script renames the row in place and can be run again", () => {
  const script = readFileSync(new URL("../rename-gas-expense-estimate.cjs", import.meta.url), "utf8");
  assert.ok(script.includes("WHERE user_id = ${userId} AND (item = ${OLD_NAME} OR item = ${ITEM.item})"), "matches the old or the new name");
  assert.ok(script.includes("monthly_cost = ${ITEM.monthlyCost}") && script.includes("recur_type = ${ITEM.recurType}"));
});

test("the seed data uses the new name and amount too", () => {
  const seed = readFileSync(new URL("../seed-finances.cjs", import.meta.url), "utf8");
  assert.ok(seed.includes(`{ item: "${ITEM.item}", category: "${ITEM.category}", monthlyCost: ${ITEM.monthlyCost}, recurType: "${ITEM.recurType}" }`));
  assert.ok(!seed.includes(OLD_NAME));
});
