// The order to show: the saved order for the items it knows, and any item it has not seen right after the one that precedes it by default.
export function resolveWidgetOrder<T>(saved: readonly T[] | undefined, defaults: readonly T[]): T[] {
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

// Returns the order with the item at `from` moved to `to`; the same list when either place is outside it or they match.
export function moveWidget<T>(order: readonly T[], from: number, to: number): T[] {
  const next = [...order];
  if (from === to || from < 0 || to < 0 || from >= next.length || to >= next.length) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
