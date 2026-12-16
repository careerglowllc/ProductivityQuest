import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { DEFAULT_DASH_SIZES, dashSizesInput } from "@shared/dash-layout";
import { parseDashSizes, readDashSizes, sameDashSizes } from "./dash-sizes";

const sizes = { vertical: [55, 45], top: [60, 40], bottom: [30, 70] };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("a saved layout is three pairs of percentages that each total 100", () => {
  assert.deepEqual(parseDashSizes(sizes), sizes);
  assert.deepEqual(parseDashSizes(DEFAULT_DASH_SIZES), DEFAULT_DASH_SIZES);
  assert.deepEqual(parseDashSizes({ ...sizes, top: [60.2, 39.8] })?.top, [60.2, 39.8], "the panels report decimals");
  for (const bad of [null, undefined, "x", {}, { ...sizes, top: [60, 30] }, { ...sizes, top: [0, 100] }, { ...sizes, bottom: [50] }, { ...sizes, vertical: [50, 50, 0] }, { vertical: [50, 50], top: [50, 50] }, { ...sizes, top: ["a", "b"] }]) {
    assert.equal(parseDashSizes(bad), null, JSON.stringify(bad));
  }
  assert.equal(dashSizesInput.safeParse({ ...sizes, vertical: [101, -1] }).success, false);
});

test("two layouts are the same when every size is within the panels' rounding", () => {
  const a = parseDashSizes(sizes)!;
  assert.equal(sameDashSizes(a, parseDashSizes({ ...sizes, top: [60.3, 39.7] })), true);
  assert.equal(sameDashSizes(a, parseDashSizes({ ...sizes, top: [62, 38] })), false);
  assert.equal(sameDashSizes(a, null), false);
  assert.equal(sameDashSizes(null, null), true);
});

test("the panels' layouts are read as one layout only when all three are ready", () => {
  assert.deepEqual(readDashSizes({ vertical: [55, 45], top: [60, 40], bottom: [30, 70] }), sizes);
  assert.equal(readDashSizes({ vertical: [55, 45], top: [60, 40] }), null);
  assert.equal(readDashSizes({}), null);
});

test("the default sizes are the grid as it is now, an even split", () => {
  assert.deepEqual(DEFAULT_DASH_SIZES, { vertical: [50, 50], top: [50, 50], bottom: [50, 50] });
  const dashboard = read("../pages/dashboard.tsx");
  assert.equal((dashboard.match(/defaultSize=\{50\}/g) ?? []).length, 6, "every panel still starts at 50/50");
  for (const id of ["dashboard-grid-vertical", "dashboard-grid-top", "dashboard-grid-bottom"]) assert.ok(dashboard.includes(`autoSaveId="${id}"`), id);
});

test("sizes are saved on the account, applied when they load, and an account with none takes this browser's sizes", () => {
  const dashboard = read("../pages/dashboard.tsx");
  assert.ok(dashboard.includes("ref={verticalGroup}") && dashboard.includes("ref={topGroup}") && dashboard.includes("ref={bottomGroup}"));
  assert.equal((dashboard.match(/onLayout=\{handleGridResized\}/g) ?? []).length, 3, "every divider drag is noticed");
  assert.ok(dashboard.includes("const saved = parseDashSizes(dashWidgetPrefs?.dashSizes);") && dashboard.includes("verticalGroup.current?.setLayout(saved.vertical);"), "the account's sizes win");
  assert.ok(dashboard.includes("if (mine) saveSizes(mine, true);"), "the sizes already on screen become the account's");
  assert.ok(dashboard.includes('const ownerKey = "pq-dash-sizes-owner";') && dashboard.includes("another account on this browser"), "another account's sizes are not inherited");
  assert.ok(dashboard.includes("if (!sizesReady.current) return;"), "applying the account's sizes is not saved back");
  assert.ok(dashboard.includes('window.addEventListener("pagehide", flush)'), "a resize just before closing the tab is sent");
  assert.ok(dashboard.includes("postDashPrefs({ dashSizes: sizes }, true)"));
  const resizable = read("../components/ui/resizable.tsx");
  assert.ok(resizable.includes("React.forwardRef<") && resizable.includes("ImperativePanelGroupHandle") && resizable.includes("ref={ref}"), "the grid exposes its panels");
});

test("the server only stores valid sizes, per account, alongside the other dashboard preferences", () => {
  const routes = read("../../../server/routes.ts");
  assert.ok(routes.includes("!dashSizesInput.safeParse(dashSizes).success") && routes.includes('"Invalid dashboard sizes"'));
  assert.ok(routes.includes("...(dashSizes !== undefined && { dashSizes }),"));
  assert.ok(routes.includes('import { dashSizesInput } from "@shared/dash-layout";'));
  assert.ok(read("../../../shared/schema.ts").includes("dashSizes?: { vertical: number[]; top: number[]; bottom: number[] };"));
  assert.equal((read("../../../server/storage.ts").match(/dashSizes\?: \{ vertical: number\[\]; top: number\[\]; bottom: number\[\] \};/g) ?? []).length, 2);
});
