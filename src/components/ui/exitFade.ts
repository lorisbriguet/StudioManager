import { useCallback, type RefObject } from "react";
import { MOTION, prefersReducedMotion } from "../../lib/motion";

/** What a copy must not carry: it is a picture, not a second dialog, field or document. */
const STRIPPED = ["id", "name", "role", "aria-modal", "src", "srcdoc", "data", "autofocus", "data-list-row", "data-autofocus"];
const FRAMES = "iframe, embed, object, video, audio";

/** A lifeless copy of `node`, scrolled like it. */
function pictureOf(node: HTMLElement) {
  const copy = node.cloneNode(true) as HTMLElement;
  const originals = [node, ...node.querySelectorAll<HTMLElement>("*")];
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  const scrolled: [HTMLElement, number, number][] = [];
  copies.forEach((el, i) => {
    const { scrollTop, scrollLeft } = originals[i];
    if (scrollTop || scrollLeft) scrolled.push([el, scrollTop, scrollLeft]);
    for (const attr of STRIPPED) {
      // Images keep their source: it is in the cache. A frame would load again.
      if ((attr === "src" || attr === "data") && !el.matches(FRAMES)) continue;
      el.removeAttribute(attr);
    }
  });
  copy.classList.add("exit-copy");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  return { copy, scrolled };
}

/**
 * Fades a floating panel out after React has removed it: `node` leaves an inert
 * copy in its place, which goes when the fade ends. The panel itself is closed
 * at once, so focus, keys and state never wait for the animation, and the copy
 * keeps the last content even when the caller has already cleared it.
 */
function fadeOutCopy(node: HTMLElement, ms: number) {
  if (prefersReducedMotion() || typeof node.animate !== "function" || !node.isConnected) return;
  const parent = node.parentNode;
  const before = node.previousSibling;
  const opacity = getComputedStyle(node).opacity || "1";
  const { copy, scrolled } = pictureOf(node);
  // After React's commit, before the next paint. Still there: only a ref that moved (StrictMode).
  queueMicrotask(() => {
    if (node.isConnected || !parent?.isConnected) return;
    // In its old place, so a dialog opened in the same moment stays above it.
    parent.insertBefore(copy, before?.parentNode === parent ? before.nextSibling : null);
    for (const [el, top, left] of scrolled) el.scrollTo(left, top);
    const remove = () => copy.remove();
    copy
      .animate([{ opacity }, { opacity: 0 }], { duration: ms, easing: MOTION.easeExit, fill: "forwards" })
      .finished.then(remove, remove);
  });
}

/** The `ref` of a floating panel that fades out when it closes. Pass your own ref object to keep it filled. */
export function useExitFade<T extends HTMLElement>(kind: keyof typeof MOTION.exit, ownRef?: RefObject<T | null>) {
  return useCallback(
    (node: T | null) => {
      if (ownRef) ownRef.current = node;
      if (!node) return;
      return () => {
        if (ownRef) ownRef.current = null;
        fadeOutCopy(node, MOTION.exit[kind]);
      };
    },
    [kind, ownRef]
  );
}
