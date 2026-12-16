import { createContext, useContext } from "react";
import { useReducedMotion } from "framer-motion";

// True while an entry is drawn for a PDF: every chart, counter and reveal renders at rest, with no motion.
export const StillContext = createContext(false);

export function useStill(): boolean {
  const reduced = useReducedMotion();
  return useContext(StillContext) || !!reduced;
}
