import { dashSizesInput, type DashSizes } from "@shared/dash-layout";

/** The sizes if `value` is a valid saved layout, else null. */
export function parseDashSizes(value: unknown): DashSizes | null {
  const parsed = dashSizesInput.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Whether two layouts are the same to within the rounding the panels report. */
export function sameDashSizes(a: DashSizes | null, b: DashSizes | null, tolerance = 0.5): boolean {
  if (!a || !b) return a === b;
  return (["vertical", "top", "bottom"] as const).every(key => a[key].every((size, i) => Math.abs(size - b[key][i]) <= tolerance));
}

/** The panels' own layouts as a DashSizes, or null while any of them is not ready or not a pair. */
export function readDashSizes(layouts: { vertical?: number[]; top?: number[]; bottom?: number[] }): DashSizes | null {
  return parseDashSizes(layouts);
}
