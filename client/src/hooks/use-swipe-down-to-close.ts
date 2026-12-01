import { useCallback, useEffect, useRef } from "react";
import { backdropOpacity, dismissTarget, shouldDismiss, sheetRadius, sheetScale } from "@/lib/sheet-gesture";

/**
 * iOS-style "swipe down to minimize" for a Radix Dialog on mobile.
 *
 * While the finger is down the dialog follows it, shrinking about the touch point, rounding its
 * corners, and letting the dimmed backdrop lift. On release it either springs back or keeps
 * going — shrinking and sliding off the bottom of the screen with the backdrop fading in step —
 * and only then closes, so there is no second fade/zoom from Radix's own exit animation.
 *
 * Attach `swipeCallbackRef` to a wrapper div placed directly inside `DialogContent` (it may be
 * `display: contents`). The gesture only starts when everything scrollable under the finger is
 * scrolled to the top, matching native iOS sheets.
 *
 * Everything is applied straight to the DOM (no React state per frame), and native listeners with
 * `{ passive: false }` are used because iOS WebViews register React's synthetic touchmove as
 * passive, which can't call preventDefault() to stop the page scrolling mid-drag.
 *
 * `baseTransform` must match the positioning transform DialogContent already has (Radix's default
 * centered dialog uses `translate(-50%, -50%)`); pass `""` for dialogs that are full-screen.
 */
export function useSwipeDownToClose(
  open: boolean,
  onOpenChange: (open: boolean) => void,
  enabled: boolean,
  baseTransform: string = "",
) {
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const openRef = useRef(open);
  openRef.current = open;
  const baseRef = useRef(baseTransform);
  baseRef.current = baseTransform;

  const cleanupRef = useRef<(() => void) | null>(null);

  const swipeCallbackRef = useCallback(
    (node: HTMLElement | null) => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (!node || !enabled) return;

      const g = {
        active: false,
        dragging: false,
        closing: false,
        scrollers: [] as HTMLElement[],
        startX: 0,
        startY: 0,
        dragStartY: 0,
        lastY: 0,
        lastTime: 0,
        velocity: 0,
        offset: 0,
        originY: 0,
        content: null as HTMLElement | null,
        overlay: null as HTMLElement | null,
      };

      const transformAt = (y: number, scale: number) => {
        const base = baseRef.current;
        return `${base ? `${base} ` : ""}translateY(${y}px) scale(${scale})`;
      };

      const apply = (offset: number) => {
        const { content, overlay } = g;
        if (!content) return;
        const h = window.innerHeight;
        content.style.transform = transformAt(offset, sheetScale(offset, h));
        content.style.borderRadius = `${sheetRadius(offset)}px`;
        if (overlay) overlay.style.opacity = String(backdropOpacity(offset, h));
      };

      const clearStyles = () => {
        const { content, overlay } = g;
        if (content) {
          content.getAnimations().forEach((a) => a.cancel());
          content.style.transform = "";
          content.style.transformOrigin = "";
          content.style.borderRadius = "";
          content.style.transition = "";
          content.style.willChange = "";
          content.style.animation = "";
        }
        if (overlay) {
          overlay.getAnimations().forEach((a) => a.cancel());
          overlay.style.opacity = "";
          overlay.style.transition = "";
          overlay.style.animation = "";
        }
      };

      const onStart = (e: TouchEvent) => {
        g.active = false;
        if (g.closing || e.touches.length !== 1) return;
        const content = node.closest<HTMLElement>('[role="dialog"]');
        if (!content) return;
        g.content = content;
        const prev = content.previousElementSibling as HTMLElement | null;
        g.overlay = prev?.hasAttribute("data-dialog-overlay") ? prev : null;

        // Collect every scrollable between the finger and the dialog; all must be at the top.
        g.scrollers = [];
        let el = e.target instanceof HTMLElement ? e.target : null;
        while (el) {
          if (el.scrollHeight > el.clientHeight + 1) {
            const oy = getComputedStyle(el).overflowY;
            if (oy === "auto" || oy === "scroll" || oy === "overlay") g.scrollers.push(el);
          }
          if (el === content) break;
          el = el.parentElement;
        }
        if (g.scrollers.some((s) => s.scrollTop > 5)) return;

        const t = e.touches[0];
        g.active = true;
        g.dragging = false;
        g.startX = t.clientX;
        g.startY = t.clientY;
        g.lastY = t.clientY;
        g.lastTime = performance.now();
        g.velocity = 0;
        g.offset = 0;
      };

      const onMove = (e: TouchEvent) => {
        if (!g.active || g.closing || !g.content) return;
        const t = e.touches[0];
        const now = performance.now();
        const dt = now - g.lastTime;
        if (dt > 0) g.velocity = 0.7 * g.velocity + 0.3 * ((t.clientY - g.lastY) / dt);
        g.lastY = t.clientY;
        g.lastTime = now;

        if (!g.dragging) {
          const dy = t.clientY - g.startY;
          const dx = t.clientX - g.startX;
          if (dy > 6 && dy > Math.abs(dx) * 1.2 && g.scrollers.every((s) => s.scrollTop <= 1)) {
            g.dragging = true;
            g.dragStartY = t.clientY;
            const rect = g.content.getBoundingClientRect();
            // Scale about the finger so the spot being held stays under it, like iOS.
            g.originY = Math.min(Math.max(t.clientY - rect.top, 0), rect.height);
            g.content.style.transformOrigin = `${t.clientX - rect.left}px ${g.originY}px`;
            g.content.style.transition = "none";
            g.content.style.willChange = "transform, border-radius";
            if (g.overlay) {
              g.overlay.style.transition = "none";
              g.overlay.style.animation = "none";
            }
          } else {
            return;
          }
        }

        g.offset = Math.max(0, t.clientY - g.dragStartY);
        apply(g.offset);
        if (e.cancelable) e.preventDefault();
      };

      const snapBack = () => {
        const { content, overlay } = g;
        if (!content) return;
        const ease = "0.45s cubic-bezier(0.32, 0.72, 0, 1)";
        content.style.transition = `transform ${ease}, border-radius ${ease}`;
        content.style.transform = transformAt(0, 1);
        content.style.borderRadius = "0px";
        if (overlay) {
          overlay.style.transition = `opacity ${ease}`;
          overlay.style.opacity = "1";
        }
        window.setTimeout(() => {
          if (!g.closing && !g.dragging) clearStyles();
        }, 470);
      };

      const dismiss = () => {
        const { content, overlay } = g;
        if (!content) return;
        g.closing = true;
        const h = window.innerHeight;
        const t = dismissTarget(g.offset, g.velocity, g.originY, h);
        const easing = "cubic-bezier(0.32, 0.72, 0, 1)";
        const curScale = sheetScale(g.offset, h);
        const curRadius = sheetRadius(g.offset);
        content.style.transition = "none";
        const slide = content.animate(
          [
            { transform: transformAt(g.offset, curScale), borderRadius: `${curRadius}px`, opacity: 1 },
            {
              transform: transformAt(g.offset + (t.translateY - g.offset) * 0.55, curScale - (curScale - t.scale) * 0.7),
              borderRadius: `${t.radius}px`,
              opacity: 1,
              offset: 0.55,
            },
            { transform: transformAt(t.translateY, t.scale), borderRadius: `${t.radius}px`, opacity: 0 },
          ],
          { duration: t.durationMs, easing, fill: "forwards" },
        );
        overlay?.animate(
          [{ opacity: backdropOpacity(g.offset, h) }, { opacity: 0 }],
          { duration: t.durationMs, easing: "ease-out", fill: "forwards" },
        );
        slide.finished
          .then(() => {
            // Radix's own exit animation would replay a fade/zoom on an already-gone dialog.
            content.style.animation = "none";
            if (overlay) overlay.style.animation = "none";
            onOpenChangeRef.current(false);
            window.setTimeout(() => {
              // The parent refused to close — put the dialog back instead of leaving it invisible.
              if (openRef.current && content.isConnected) {
                g.closing = false;
                clearStyles();
              }
            }, 150);
          })
          .catch(() => {
            g.closing = false;
          });
      };

      const onEnd = () => {
        if (!g.active) return;
        g.active = false;
        if (!g.dragging) return;
        g.dragging = false;
        if (shouldDismiss(g.offset, g.velocity, window.innerHeight)) dismiss();
        else snapBack();
      };

      node.addEventListener("touchstart", onStart, { passive: true });
      node.addEventListener("touchmove", onMove, { passive: false });
      node.addEventListener("touchend", onEnd, { passive: true });
      node.addEventListener("touchcancel", onEnd, { passive: true });
      cleanupRef.current = () => {
        node.removeEventListener("touchstart", onStart);
        node.removeEventListener("touchmove", onMove);
        node.removeEventListener("touchend", onEnd);
        node.removeEventListener("touchcancel", onEnd);
      };
    },
    [enabled],
  );

  useEffect(() => () => cleanupRef.current?.(), []);

  return { swipeCallbackRef };
}
