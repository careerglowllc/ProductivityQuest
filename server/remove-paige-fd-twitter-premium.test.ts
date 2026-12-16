import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const { ITEMS } = createRequire(import.meta.url)("../remove-paige-fd-twitter-premium.cjs") as { ITEMS: string[] };
const script = readFileSync(new URL("../remove-paige-fd-twitter-premium.cjs", import.meta.url), "utf8");

test("only the Paige FD Twitter Premium expense is removed, matched by its exact name", () => {
  assert.deepEqual(ITEMS, ["Paige FD Twitter Premium"]);
  assert.ok(script.includes("AND item = ANY(${ITEMS})") && !script.includes("ILIKE"));
});

test("the row is backed up before it is deleted, and can be put back", () => {
  assert.ok(script.indexOf("fs.writeFileSync(file") < script.indexOf("DELETE FROM financial_items"));
  assert.ok(script.includes("--undo"));
});
