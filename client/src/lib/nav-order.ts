import { moveWidget } from "@/lib/dash-widget-order";
import { resolveBlockOrder, sameOrder } from "@/lib/command-block-order";

type NavItem = { path: string };

/** The links in the order an account saved them. A button the saved order has not seen (a page added later) lands where it sits by default. */
export function orderNav<T extends NavItem>(links: readonly T[], saved: readonly string[] | undefined): T[] {
  const byPath = new Map(links.map(link => [link.path, link]));
  return resolveBlockOrder(saved, links.map(link => link.path)).map(path => byPath.get(path)!);
}

/**
 * The order to save after moving one button within its group: every group's current order, one after another,
 * with the moved group's button taken from place `from` to place `to`.
 */
export function movedNavOrder(saved: readonly string[] | undefined, groups: readonly (readonly NavItem[])[], group: number, from: number, to: number): string[] {
  return groups.flatMap((links, i) => {
    const paths = orderNav(links, saved).map(link => link.path);
    return i === group ? moveWidget(paths, from, to) : paths;
  });
}

/** Whether the groups, as saved, differ from their default order. */
export function isCustomNavOrder(saved: readonly string[] | undefined, groups: readonly (readonly NavItem[])[]): boolean {
  const defaults = groups.flatMap(links => links.map(link => link.path));
  const shown = groups.flatMap(links => orderNav(links, saved).map(link => link.path));
  return !sameOrder(shown, defaults);
}

const cacheKey = (userId: string) => `pq-nav-order:${userId}`;

/** A copy of the saved order kept per account on this device, so the menu is in place before the account's preferences arrive. */
export function readCachedNavOrder(userId: string | undefined): string[] | undefined {
  if (!userId) return undefined;
  try {
    const parsed = JSON.parse(localStorage.getItem(cacheKey(userId)) ?? "null");
    return Array.isArray(parsed) && parsed.every(path => typeof path === "string") ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function writeCachedNavOrder(userId: string | undefined, order: readonly string[]) {
  if (!userId) return;
  try {
    if (order.length > 0) localStorage.setItem(cacheKey(userId), JSON.stringify(order));
    else localStorage.removeItem(cacheKey(userId));
  } catch {
    // Storage can be full or blocked; the saved copy on the account is what counts.
  }
}
