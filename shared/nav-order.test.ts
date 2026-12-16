import assert from "node:assert/strict";
import { test } from "node:test";
import { navOrderInput } from "./nav-order";

test("a saved menu order is a list of page paths, and an empty list means the default order", () => {
  assert.equal(navOrderInput.safeParse([]).success, true);
  assert.equal(navOrderInput.safeParse(["/finances", "/dashboard", "/settings"]).success, true);
});

test("anything else is turned away before it can be saved to the account", () => {
  for (const bad of ["/dashboard", null, { 0: "/dashboard" }, [1, 2], [""], ["x".repeat(81)], Array.from({ length: 61 }, (_, i) => `/page-${i}`)]) {
    assert.equal(navOrderInput.safeParse(bad).success, false, JSON.stringify(bad)?.slice(0, 40));
  }
});
