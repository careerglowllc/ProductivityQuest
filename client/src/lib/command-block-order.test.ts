import assert from "node:assert/strict";
import { test } from "node:test";
import { blockSpans, moveBlock, resolveBlockOrder, sameOrder } from "./command-block-order";

const defaults = ["north", "attention", "principles", "ventures", "funnel", "diagnostics", "notes"];

test("with nothing saved the sections show in their default order", () => {
  assert.deepEqual(resolveBlockOrder(undefined, defaults), defaults);
  assert.deepEqual(resolveBlockOrder([], defaults), defaults);
});

test("a saved order is kept, with ids that no longer exist and repeats dropped", () => {
  assert.deepEqual(resolveBlockOrder(["notes", "gone", "ventures", "notes", "north", "attention", "principles", "funnel", "diagnostics"], defaults),
    ["notes", "ventures", "north", "attention", "principles", "funnel", "diagnostics"]);
});

test("a section the saved order has not seen lands right after the one that precedes it by default", () => {
  assert.deepEqual(resolveBlockOrder(["notes", "funnel", "attention"], defaults), ["north", "notes", "funnel", "diagnostics", "attention", "principles", "ventures"]);
  assert.deepEqual(resolveBlockOrder(["diagnostics", "funnel"], ["a", "b", "diagnostics", "funnel", "z"]), ["a", "b", "diagnostics", "funnel", "z"]);
  assert.deepEqual(resolveBlockOrder(["funnel", "a"], ["a", "b", "funnel"]), ["funnel", "a", "b"], "b follows a, which it follows by default");
  assert.deepEqual(resolveBlockOrder(["b"], ["a", "b", "c"]), ["a", "b", "c"], "a leads, c follows b");
});

test("moving a section puts it at the target place and leaves the rest in order", () => {
  assert.deepEqual(moveBlock(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveBlock(["a", "b", "c", "d"], 3, 1), ["a", "d", "b", "c"]);
  assert.deepEqual(moveBlock(["a", "b"], 0, 5), ["a", "b"], "off the end is ignored");
  const input = ["a", "b", "c"];
  moveBlock(input, 0, 2);
  assert.deepEqual(input, ["a", "b", "c"], "the original list is untouched");
});

test("sameOrder tells whether the saved order is just the default", () => {
  assert.ok(sameOrder(["a", "b"], ["a", "b"]) && !sameOrder(["a", "b"], ["b", "a"]) && !sameOrder(["a"], ["a", "b"]));
});

test("neighbouring half-width sections pair up; a lone one, or one next to a full-width one, takes the full width", () => {
  const spans = (blocks: { id: string; half?: boolean }[]) => Object.fromEntries(blockSpans(blocks));
  assert.deepEqual(spans([{ id: "a", half: true }, { id: "b", half: true }, { id: "c" }, { id: "d", half: true }, { id: "e", half: true }]),
    { a: "half", b: "half", c: "full", d: "half", e: "half" });
  assert.deepEqual(spans([{ id: "a", half: true }, { id: "b" }, { id: "c", half: true }]), { a: "full", b: "full", c: "full" });
  assert.deepEqual(spans([{ id: "a", half: true }, { id: "b", half: true }, { id: "c", half: true }]), { a: "half", b: "half", c: "full" }, "the third has no partner");
});
