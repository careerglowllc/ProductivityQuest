import assert from "node:assert/strict";
import { test } from "node:test";
import { PRIMARY_NAV, SECONDARY_NAV } from "@/components/nav-config";
import { isCustomNavOrder, movedNavOrder, orderNav, readCachedNavOrder, writeCachedNavOrder } from "./nav-order";

const groups = [PRIMARY_NAV, SECONDARY_NAV];
const paths = (links: readonly { path: string }[]) => links.map(link => link.path);
const defaults = [...paths(PRIMARY_NAV), ...paths(SECONDARY_NAV)];

test("every menu button has its own path, so a path can name it in a saved order", () => {
  assert.equal(new Set(defaults).size, defaults.length);
});

test("with nothing saved the menu keeps its default order", () => {
  assert.deepEqual(paths(orderNav(PRIMARY_NAV, undefined)), paths(PRIMARY_NAV));
  assert.deepEqual(paths(orderNav(SECONDARY_NAV, [])), paths(SECONDARY_NAV));
  assert.equal(isCustomNavOrder(undefined, groups), false);
  assert.equal(isCustomNavOrder([], groups), false);
  assert.equal(isCustomNavOrder(defaults, groups), false, "saving the default order back is not a custom order");
});

test("a saved order puts each list's buttons where they were left, whichever list they came from", () => {
  const primarySaved = paths(PRIMARY_NAV).reverse();
  const secondarySaved = ["/settings", "/shop", "/campaigns", "/npcs", "/more"];
  const saved = [...secondarySaved, ...primarySaved];
  assert.deepEqual(paths(orderNav(PRIMARY_NAV, saved)), primarySaved);
  assert.deepEqual(paths(orderNav(SECONDARY_NAV, saved)), secondarySaved);
  assert.equal(isCustomNavOrder(saved, groups), true);
});

test("buttons that are gone are ignored, and a page added later lands after the button before it by default", () => {
  const old = defaults.filter(path => path !== "/explore");
  assert.deepEqual(paths(orderNav(PRIMARY_NAV, [...old.slice(0, 5), "/removed", ...old.slice(5)])), paths(PRIMARY_NAV));
  const reversed = paths(PRIMARY_NAV).filter(path => path !== "/explore").reverse();
  const shown = paths(orderNav(PRIMARY_NAV, reversed));
  assert.equal(shown.length, PRIMARY_NAV.length);
  assert.equal(shown[shown.indexOf("/command-center") + 1], "/explore", "Explore follows Command Center, as it does by default");
  assert.deepEqual(shown.filter(path => path !== "/explore"), reversed, "the rest keep the order that was saved");
});

test("moving a button changes only its own list and saves both", () => {
  const next = movedNavOrder(undefined, groups, 0, 5, 0);
  assert.deepEqual(next.slice(0, 2), ["/journal", "/dashboard"]);
  assert.equal(next.length, defaults.length);
  assert.deepEqual(next.slice(PRIMARY_NAV.length), paths(SECONDARY_NAV), "More is untouched");
  const more = movedNavOrder(next, groups, 1, 4, 1);
  assert.deepEqual(more.slice(0, PRIMARY_NAV.length), next.slice(0, PRIMARY_NAV.length), "the main list keeps the order it was given");
  assert.deepEqual(more.slice(PRIMARY_NAV.length, PRIMARY_NAV.length + 2), ["/campaigns", "/settings"]);
  assert.deepEqual(orderNav(PRIMARY_NAV, more).map(link => link.path), more.slice(0, PRIMARY_NAV.length));
});

test("a move to or from a place outside the list changes nothing", () => {
  assert.deepEqual(movedNavOrder(undefined, groups, 0, 2, 2), defaults);
  assert.deepEqual(movedNavOrder(undefined, groups, 0, -1, 3), defaults);
  assert.deepEqual(movedNavOrder(undefined, groups, 1, 1, 99), defaults);
});

test("the order is kept per account on this device, and anything unreadable counts as nothing saved", () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  try {
    writeCachedNavOrder("user-a", ["/finances", "/dashboard"]);
    assert.deepEqual(readCachedNavOrder("user-a"), ["/finances", "/dashboard"]);
    assert.equal(readCachedNavOrder("user-b"), undefined, "another account on this device does not see it");
    assert.equal(readCachedNavOrder(undefined), undefined);
    store.set("pq-nav-order:user-b", "{not json");
    assert.equal(readCachedNavOrder("user-b"), undefined);
    store.set("pq-nav-order:user-b", JSON.stringify([1, 2]));
    assert.equal(readCachedNavOrder("user-b"), undefined);
    writeCachedNavOrder("user-a", []);
    assert.equal(store.has("pq-nav-order:user-a"), false, "a reset forgets the saved copy");
  } finally {
    delete (globalThis as any).localStorage;
  }
});
