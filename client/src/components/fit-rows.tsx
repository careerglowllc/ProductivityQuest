import { useLayoutEffect, useRef, type ReactNode } from "react";

/** How many leading rows fit above `limit`, given each row's bottom edge, never fewer than `min`. */
export function rowsThatFit(bottoms: readonly number[], limit: number, min: number): number {
  let fit = 0;
  while (fit < bottoms.length && bottoms[fit] <= limit + 0.5) fit++;
  return Math.min(bottoms.length, Math.max(fit, min));
}

/**
 * A scrolling box that shows as many of its `[data-fit-row]` rows as fit its height, and hides the rest, so a taller
 * widget lists more. It measures with every row showing, so a resize can always bring hidden rows back.
 */
export function FitRows({ enabled, min, className, children }: { enabled: boolean; min: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const fit = () => {
    const el = box.current;
    if (!el) return;
    const rows = Array.from(el.querySelectorAll<HTMLElement>("[data-fit-row]"));
    rows.forEach(row => { row.hidden = false; });
    if (!rows.length) return;
    if (!enabled) { rows.forEach((row, i) => { row.hidden = i >= min; }); return; }
    const top = el.getBoundingClientRect().top - el.scrollTop;
    const limit = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom || "0");
    const count = rowsThatFit(rows.map(row => row.getBoundingClientRect().bottom - top), limit, min);
    rows.forEach((row, i) => { row.hidden = i >= count; });
  };
  // Every render may add or drop rows; a resize of the box changes how many fit.
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled, min]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} className={className}>{children}</div>;
}
