import { z } from "zod";

// The order of the side menu's buttons as an account arranged them, as the page path of each button.
// An empty list means the default order. Saved per account with the other widget preferences.
export const navOrderInput = z.array(z.string().min(1).max(80)).max(60);
