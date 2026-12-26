import { useLayoutEffect, type RefObject } from "react";

/** On an element of <body> that must keep working over a dialog (the toasts). */
export const STAYS_LIVE = "data-stays-live";

/** How many open dialogs keep each element inert. */
const holds = new Map<HTMLElement, number>();

/**
 * While `open`, everything under the dialog is inert: not clickable, not
 * reachable by Tab or by a screen reader. Panels sit on <body> in opening
 * order, so "under" is what comes before it; a menu opened from the dialog
 * comes after. `ref` is the dialog's own element on <body>.
 */
export function useInertBehind(open: boolean, ref: RefObject<HTMLElement | null>) {
  // Layout effect: the page is live again before the dialog's passive cleanup gives the focus back.
  useLayoutEffect(() => {
    if (!open) return;
    const held: HTMLElement[] = [];
    for (let el = ref.current?.previousElementSibling; el; el = el.previousElementSibling) {
      if (!(el instanceof HTMLElement) || el.tagName === "SCRIPT" || el.hasAttribute(STAYS_LIVE)) continue;
      const n = holds.get(el) ?? 0;
      // Inert for a reason of its own (the fading copy of a closed panel): leave it.
      if (n === 0 && el.hasAttribute("inert")) continue;
      el.setAttribute("inert", "");
      holds.set(el, n + 1);
      held.push(el);
    }
    return () => {
      for (const el of held) {
        const n = (holds.get(el) ?? 1) - 1;
        if (n > 0) holds.set(el, n);
        else {
          holds.delete(el);
          el.removeAttribute("inert");
        }
      }
    };
  }, [open, ref]);
}
