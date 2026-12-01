// Pure math behind the iOS-style "swipe a sheet down to minimize" gesture
// (see hooks/use-swipe-down-to-close.ts). Kept free of DOM so it can be unit tested.

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Scale of the sheet while dragged `offset` px down: it shrinks the further it is pulled. */
export function sheetScale(offset: number, screenH: number): number {
  return 1 - 0.4 * clamp(offset / screenH, 0, 1);
}

/** Corner radius (px) of the sheet — it rounds off as soon as it leaves the top edge. */
export function sheetRadius(offset: number): number {
  return clamp(offset / 50, 0, 1) * 28;
}

/** Opacity of the dimming backdrop — it lifts as the sheet moves away. */
export function backdropOpacity(offset: number, screenH: number): number {
  return 1 - clamp(offset / (screenH * 0.8), 0, 1);
}

/** Dismiss on a quick flick, a long pull, or a moderate pull with some downward speed. Velocity is px/ms. */
export function shouldDismiss(offset: number, velocity: number, screenH: number): boolean {
  return (
    (velocity > 0.4 && offset > 20) ||
    offset > screenH * 0.25 ||
    (offset > 80 && velocity > 0.12)
  );
}

export interface DismissTarget {
  translateY: number;
  scale: number;
  radius: number;
  durationMs: number;
}

/**
 * Where the sheet ends up when it is let go: much smaller and pushed past the bottom edge, as if
 * it were being tucked away. `originY` is the scale origin inside the sheet (the finger position),
 * since scaling about that point pulls the sheet's top edge towards it.
 */
export function dismissTarget(offset: number, velocity: number, originY: number, screenH: number): DismissTarget {
  const scale = 0.35;
  const clearsScreen = screenH * 0.92 - originY * (1 - scale);
  const translateY = Math.max(screenH * 0.85, clearsScreen, offset + screenH * 0.1);
  const speed = Math.max(velocity, 0.9);
  const durationMs = Math.round(clamp((translateY - offset) / speed, 300, 480));
  return { translateY, scale, radius: 32, durationMs };
}
