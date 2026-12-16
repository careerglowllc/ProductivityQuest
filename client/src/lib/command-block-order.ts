import { moveWidget } from "@/lib/dash-widget-order";

/**
 * The order to show the sections in: the saved order for the sections it knows, and any section it has not seen
 * (a log added later) right after the one that precedes it by default.
 */
export function resolveBlockOrder(saved: readonly string[] | undefined, defaults: readonly string[]): string[] {
  const known = new Set(defaults);
  const result = (saved ?? []).filter((id, i, all) => known.has(id) && all.indexOf(id) === i);
  defaults.forEach((id, i) => {
    if (result.includes(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const place = result.indexOf(defaults[j]);
      if (place !== -1) { at = place + 1; break; }
    }
    result.splice(at, 0, id);
  });
  return result;
}

export const moveBlock = moveWidget;

export const sameOrder = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/** Which blocks sit two to a row: neighbouring half-width blocks pair up, a lone one takes the full width. */
export function blockSpans(blocks: readonly { id: string; half?: boolean }[]): Map<string, "half" | "full"> {
  const spans = new Map<string, "half" | "full">();
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].half && blocks[i + 1]?.half) { spans.set(blocks[i].id, "half"); spans.set(blocks[i + 1].id, "half"); i++; }
    else spans.set(blocks[i].id, "full");
  }
  return spans;
}
