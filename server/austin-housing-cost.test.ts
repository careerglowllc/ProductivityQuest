import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { OLD_ITEM, ITEM, MONTHLY_CENTS } = createRequire(import.meta.url)("../update-austin-housing-cost.cjs") as { OLD_ITEM: string; ITEM: string; MONTHLY_CENTS: number };
const page = readFileSync(new URL("../client/src/pages/finances.tsx", import.meta.url), "utf8");

test("Austin Housing (FiveTwo) is $1,767 a month, stored in cents, renamed from the tentative placeholder", () => {
  assert.equal(OLD_ITEM, "Tentative Austin Housing Cost");
  assert.equal(ITEM, "Austin Housing (FiveTwo)");
  assert.equal(MONTHLY_CENTS, 176700);
});

test("the page's starting value for that line uses the new name and price, and does not recreate the old line", () => {
  const seed = page.slice(page.indexOf(`item: "${ITEM}"`), page.indexOf("notes:", page.indexOf(`item: "${ITEM}"`)));
  assert.ok(seed.includes(`monthlyCost: ${MONTHLY_CENTS}`));
  assert.ok(page.includes(`i.item === "${ITEM}" || i.item === "${OLD_ITEM}"`));
  assert.ok(!page.includes(`item: "${OLD_ITEM}"`));
});

test("the script renames only that line and does not run twice over", () => {
  const script = readFileSync(new URL("../update-austin-housing-cost.cjs", import.meta.url), "utf8");
  assert.ok(script.includes("item IN (${OLD_ITEM}, ${ITEM}) AND (item <> ${ITEM} OR monthly_cost <> ${MONTHLY_CENTS})"));
  assert.ok(script.includes("Already"));
});
