import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { ReorderableNavRow } from "./reorderable-nav-row";

const noop = () => {};
const row = (props: Partial<Parameters<typeof ReorderableNavRow>[0]> = {}) => renderToStaticMarkup(
  <ReorderableNavRow label="Finances" onDragStart={noop} onDragEnd={noop} onDragOver={noop} onDrop={noop} onMove={noop} {...props}><a href="/finances">Finances</a></ReorderableNavRow>,
);
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("hovering a menu button shows a six-dot grip on its right that can be dragged", () => {
  const html = row();
  assert.ok(html.includes('aria-label="Drag to move Finances"') && html.includes('draggable="true"'));
  assert.equal((html.match(/<circle/g) ?? []).length, 6, "six dots");
  assert.ok(html.includes("opacity-0") && html.includes("group-hover/nav:opacity-100") && html.includes("focus-visible:opacity-100"), "shown on hover or focus");
  assert.ok(html.includes("right-1.5"));
  assert.ok(html.includes("<a href=\"/finances\">Finances</a>"), "the button itself is untouched");
});

test("the slim icon rail has no grip, and the row shows when it is being dragged or is where it would land", () => {
  assert.ok(!row({ collapsed: true }).includes("Drag to move"));
  assert.ok(row({ dragging: true }).includes("opacity-40"));
  assert.ok(!row().includes("opacity-40") && !row().includes("after:ring-2"));
  assert.ok(row({ dropTarget: true }).includes("after:ring-2"));
});

test("the sidebar keeps each list's saved order, only lets a button move within its own list, and offers a reset when changed", () => {
  const sidebar = source("./app-sidebar.tsx");
  assert.ok(sidebar.includes("{navRows(0, PRIMARY_NAV)}") && sidebar.includes("{navRows(1, SECONDARY_NAV)}"));
  assert.ok(sidebar.includes("orderNav(links, navOrder)") && sidebar.includes("navDrag?.group === group"));
  assert.ok(sidebar.includes("saveNavOrder(movedNavOrder(navOrder, navGroups, group, from, to))"));
  assert.ok(sidebar.includes("{customNavOrder && (") && sidebar.includes("Reset menu order"));
  assert.ok(sidebar.includes('"pl-3.5 pr-9"'), "the label leaves room for the grip");
});

test("the order is saved on the signed-in account and cached per account, not shared across accounts", () => {
  const hook = source("../hooks/use-nav-order.ts");
  assert.ok(hook.includes('queryKey: ["/api/widget-preferences"]') && hook.includes('apiRequest("POST", "/api/widget-preferences", { navOrder: next }'));
  assert.ok(hook.includes("readCachedNavOrder(userId)") && hook.includes("writeCachedNavOrder(userId, next)"));
  assert.ok(source("../lib/nav-order.ts").includes("`pq-nav-order:${userId}`"));
  const routes = source("../../../server/routes.ts");
  assert.ok(routes.includes("!navOrderInput.safeParse(navOrder).success") && routes.includes("...(navOrder !== undefined && { navOrder })"));
  assert.ok(source("../../../shared/schema.ts").includes("navOrder?: string[];"));
  assert.equal((source("../../../server/storage.ts").match(/navOrder\?: string\[\];/g) ?? []).length, 2);
});
