import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { ITEM } = createRequire(import.meta.url)("../add-paige-fd-twitter-premium.cjs") as {
  ITEM: { item: string; category: string; tags: string[]; monthlyCost: number; recurType: string; notes: string };
};
const page = readFileSync(new URL("../client/src/pages/finances.tsx", import.meta.url), "utf8");
const listOf = (name: string) => Array.from(page.slice(page.indexOf(`const ${name} = [`), page.indexOf("];", page.indexOf(`const ${name} = [`))).matchAll(/"([^"]+)"/g), (m) => m[1]);

test("Paige FD Twitter Premium is $8 a month, billed monthly, stored in cents", () => {
  assert.equal(ITEM.item, "Paige FD Twitter Premium");
  assert.equal(ITEM.monthlyCost, 800);
  assert.equal(ITEM.recurType, "Monthly");
  assert.ok(listOf("RECUR_TYPES").includes(ITEM.recurType));
});

test("it is a Business expense paid to X, using a category the Finances page knows", () => {
  assert.equal(ITEM.category, "Business");
  assert.ok(listOf("CATEGORIES").includes(ITEM.category));
  assert.deepEqual(ITEM.tags, ["Business"]);
  assert.match(ITEM.notes, /paid monthly to X/);
});

test("the script does not insert it twice", () => {
  const script = readFileSync(new URL("../add-paige-fd-twitter-premium.cjs", import.meta.url), "utf8");
  assert.ok(script.includes("WHERE user_id = ${userId} AND item = ${ITEM.item}"));
  assert.ok(script.includes("Already exists"));
});
