import { z } from "zod";

// How the desktop dashboard's 2x2 grid is divided, as percentages that each total 100:
// the top row against the bottom row, then the two widgets in the top row, then the two in the bottom row.
const pair = z.tuple([z.number().min(1).max(99), z.number().min(1).max(99)])
  .refine(([a, b]) => Math.abs(a + b - 100) < 0.5, "Sizes must total 100%");
export const dashSizesInput = z.object({ vertical: pair, top: pair, bottom: pair });
export type DashSizes = z.infer<typeof dashSizesInput>;

export const DEFAULT_DASH_SIZES: DashSizes = { vertical: [50, 50], top: [50, 50], bottom: [50, 50] };
