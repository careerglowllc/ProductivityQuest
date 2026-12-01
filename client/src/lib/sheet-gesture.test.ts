import assert from "node:assert/strict";
import { test } from "node:test";
import { backdropOpacity, dismissTarget, shouldDismiss, sheetRadius, sheetScale } from "./sheet-gesture";

const H = 800;

test("the sheet starts at rest and shrinks, rounds and un-dims as it is pulled down", () => {
  assert.equal(sheetScale(0, H), 1);
  assert.equal(sheetRadius(0), 0);
  assert.equal(backdropOpacity(0, H), 1);
  assert.ok(Math.abs(sheetScale(200, H) - 0.9) < 1e-9);
  assert.equal(sheetRadius(200), 28);
  assert.ok(Math.abs(backdropOpacity(320, H) - 0.5) < 1e-9);
});

test("the drag visuals never go past their limits", () => {
  assert.ok(Math.abs(sheetScale(5000, H) - 0.6) < 1e-9);
  assert.equal(sheetScale(-50, H), 1);
  assert.equal(backdropOpacity(5000, H), 0);
});

test("a flick, a long pull, or a moderate pull with speed dismisses", () => {
  assert.equal(shouldDismiss(40, 0.6, H), true);
  assert.equal(shouldDismiss(250, 0, H), true);
  assert.equal(shouldDismiss(100, 0.2, H), true);
});

test("a short, slow pull snaps back", () => {
  assert.equal(shouldDismiss(60, 0.05, H), false);
  assert.equal(shouldDismiss(150, 0, H), false);
  assert.equal(shouldDismiss(5, 1, H), false);
});

test("a dismissed sheet ends much smaller and fully below the screen", () => {
  const t = dismissTarget(200, 0.5, 100, H);
  const top = 100 * (1 - t.scale) + t.translateY;
  assert.ok(t.scale < 0.5);
  assert.ok(top >= H * 0.9);
});

test("a sheet dragged past the usual target keeps moving down", () => {
  assert.ok(dismissTarget(780, 0.5, 400, H).translateY > 780);
});

test("the dismiss animation takes between 300 and 480 ms", () => {
  assert.equal(dismissTarget(200, 5, 0, H).durationMs, 300);
  assert.equal(dismissTarget(0, 0, 0, H).durationMs, 480);
});
