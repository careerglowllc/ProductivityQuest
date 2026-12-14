import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { ITEM } = createRequire(import.meta.url)("../add-higgsfield-ai.cjs") as {
  ITEM: { item: string; category: string; tags: string[]; monthlyCost: number; recurType: string };
};
const page = readFileSync(new URL("../client/src/pages/finances.tsx", import.meta.url), "utf8");
const listOf = (name: string) => Array.from(page.slice(page.indexOf(`const ${name} = [`), page.indexOf("];", page.indexOf(`const ${name} = [`))).matchAll(/"([^"]+)"/g), (m) => m[1]);

test("Higgsfield AI is $1 a month, billed monthly, stored in cents", () => {
  assert.equal(ITEM.item, "Higgsfield AI");
  assert.equal(ITEM.monthlyCost, 100);
  assert.equal(ITEM.recurType, "Monthly");
  assert.ok(listOf("RECUR_TYPES").includes(ITEM.recurType));
});

test("it is a Business expense using a category the Finances page knows", () => {
  assert.equal(ITEM.category, "Business");
  assert.ok(listOf("CATEGORIES").includes(ITEM.category));
  assert.deepEqual(ITEM.tags, ["Business"]);
});

test("the script does not insert it twice", () => {
  const script = readFileSync(new URL("../add-higgsfield-ai.cjs", import.meta.url), "utf8");
  assert.ok(script.includes("WHERE user_id = ${userId} AND item = ${ITEM.item}"));
  assert.ok(script.includes("Already exists"));
});
