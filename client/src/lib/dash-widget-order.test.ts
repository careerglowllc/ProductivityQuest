import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { moveWidget } from "./dash-widget-order";

const order = ["skills", "schedule", "tasks", "finance"];

test("moving a widget puts it in the new place and shifts the others", () => {
  assert.deepEqual(moveWidget(order, 0, 1), ["schedule", "skills", "tasks", "finance"]);
  assert.deepEqual(moveWidget(order, 3, 2), ["skills", "schedule", "finance", "tasks"]);
  assert.deepEqual(moveWidget(order, 0, 3), ["schedule", "tasks", "finance", "skills"]);
  assert.deepEqual(moveWidget(order, 3, 0), ["finance", "skills", "schedule", "tasks"]);
});

test("a move that goes nowhere or off the list leaves the order alone, and the original is never changed", () => {
  for (const [from, to] of [[1, 1], [0, -1], [3, 4], [-1, 2], [9, 0]]) assert.deepEqual(moveWidget(order, from, to), order);
  assert.notEqual(moveWidget(order, 1, 1), order);
  assert.deepEqual(order, ["skills", "schedule", "tasks", "finance"]);
});

const dashboard = readFileSync(new URL("../pages/dashboard.tsx", import.meta.url), "utf8");

test("on a phone the widgets are reordered with up and down buttons, not by dragging", () => {
  assert.ok(dashboard.includes("draggable={!isMobile}"), "touch drag is off so scrolling and taps are not hijacked");
  assert.ok(dashboard.includes("const dragHandleBar = isMobile ? null"), "no grip handle on a phone");
  assert.ok(dashboard.includes('data-testid="reorder-widgets-toggle"') && dashboard.includes('"Done" : "Reorder widgets"'));
  assert.ok(dashboard.includes("aria-label={`Move ${DASH_WIDGET_LABELS[key]} ${name}`}"));
  assert.ok(dashboard.includes("disabled={i + delta < 0 || i + delta >= dashWidgetOrder.length}"), "the first cannot go up and the last cannot go down");
  assert.ok(dashboard.includes("h-11 w-11"), "buttons are 44px touch targets");
});

test("a button move and a desktop drop save the order the same way, and the moved widget is scrolled into view", () => {
  const fn = dashboard.slice(dashboard.indexOf("function moveDashWidget"), dashboard.indexOf("const nudgeDashWidget"));
  assert.ok(fn.includes("moveWidget(dashWidgetOrder, from, to)"));
  assert.ok(fn.includes('localStorage.setItem("dash-widget-order"') && fn.includes("saveDashWidgetPrefs(next)"));
  assert.ok(dashboard.includes("moveDashWidget(dashDragSrcIdx.current, idx)"), "desktop drop uses the same move");
  assert.ok(dashboard.includes("data-dash-widget={key}") && dashboard.includes("scrollIntoView"));
});

import { resolveWidgetOrder } from "./dash-widget-order";

const DEFAULT = ["tasks", "schedule", "skills", "finance"];

test("a saved order is what comes back, not the default order (it used to reset to the default on every load)", () => {
  assert.deepEqual(resolveWidgetOrder(["finance", "skills", "schedule", "tasks"], DEFAULT), ["finance", "skills", "schedule", "tasks"]);
  assert.deepEqual(resolveWidgetOrder(["schedule", "tasks", "finance", "skills"], DEFAULT), ["schedule", "tasks", "finance", "skills"]);
  assert.deepEqual(resolveWidgetOrder(DEFAULT, DEFAULT), DEFAULT);
});

test("nothing saved gives the default; widgets it does not know are dropped, repeats too, and new ones land after their default neighbour", () => {
  assert.deepEqual(resolveWidgetOrder(undefined, DEFAULT), DEFAULT);
  assert.deepEqual(resolveWidgetOrder([], DEFAULT), DEFAULT);
  assert.deepEqual(resolveWidgetOrder(["finance", "gone", "tasks", "finance", "schedule", "skills"], DEFAULT), ["finance", "tasks", "schedule", "skills"]);
  assert.deepEqual(resolveWidgetOrder(["skills", "finance"], DEFAULT), ["tasks", "schedule", "skills", "finance"], "tasks and schedule have no saved neighbour, so they lead");
  assert.deepEqual(resolveWidgetOrder(["finance", "tasks"], DEFAULT), ["finance", "tasks", "schedule", "skills"]);
});

test("the dashboard's default layout is Top priority tasks, Today's schedule, Skills overview, Financial overview, and it uses the resolver", () => {
  assert.ok(dashboard.includes('const DEFAULT_DASH_ORDER: DashWidgetKey[] = ["tasks", "schedule", "skills", "finance"];'));
  assert.ok(dashboard.includes("return resolveWidgetOrder(JSON.parse(saved) as DashWidgetKey[], DEFAULT_DASH_ORDER)") || dashboard.includes("resolveWidgetOrder(JSON.parse(saved) as DashWidgetKey[], DEFAULT_DASH_ORDER)"));
  assert.ok(dashboard.includes("resolveWidgetOrder(dashWidgetPrefs.dashOrder as DashWidgetKey[], DEFAULT_DASH_ORDER)"), "the account's saved order is applied as saved");
  assert.ok(!dashboard.includes("DEFAULT_DASH_ORDER.filter(k =>"), "the old code that rebuilt the order from the default is gone");
  // Grid cells in reading order: top left, top right, bottom left, bottom right.
  for (const [i, cell] of ["Top Left", "Top Right", "Bottom Left", "Bottom Right"].entries()) {
    assert.ok(dashboard.includes(`{/* ${cell} */}`) && dashboard.includes(`renderDashWidget(dashWidgetOrder[${i}], ${i})`), cell);
  }
});

test("the order is saved on the account as soon as a widget moves, and kept in the cache so a later save cannot undo it", () => {
  assert.ok(dashboard.includes("saveDashWidgetPrefs(next);"));
  assert.ok(dashboard.includes('queryClient.setQueryData<Record<string, unknown>>(["/api/widget-preferences"], old => ({ ...(old ?? {}), dashOrder: order }));'));
  assert.ok(dashboard.includes("postDashPrefs({ dashOrder: order }, true)"), "and survives the page closing");
});
