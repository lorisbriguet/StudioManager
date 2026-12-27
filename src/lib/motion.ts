/**
 * True when motion should be cut: the OS asks for reduced motion, or the app's
 * own "Reduce motion" setting is on (the `reduce-motion` class on <html>).
 * CSS covers animations and transitions (index.css); this is for motion
 * started from script, such as smooth scrolling.
 */
export function prefersReducedMotion(): boolean {
  if (document.documentElement.classList.contains("reduce-motion")) return true;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** "smooth", or "auto" (a jump) when motion is reduced. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");

/** Times and curves that script needs; the CSS ones are the tokens in index.css. */
export const MOTION = {
  easeExit: "cubic-bezier(0.3, 0, 1, 1)",
  easeMove: "cubic-bezier(0.2, 0, 0, 1)",
  /** How long a closing panel takes to fade. */
  exit: { modal: 140, bar: 120, popover: 80 },
  /** A row that leaves a list: it fades, then its place closes. */
  rowFade: 160,
  rowCollapse: 120,
  /** Nothing shows for a load shorter than this… */
  loadingDelay: 180,
  /** …and what does show stays at least this long. */
  loadingMin: 300,
} as const;

/** Fades a row and closes its place. Resolves when the caller can remove it; at once when motion is reduced. */
export async function exitRow(row: HTMLElement): Promise<void> {
  if (prefersReducedMotion() || typeof row.animate !== "function") return;
  const height = `${row.offsetHeight}px`;
  row.style.pointerEvents = "none";
  const fade = row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.rowFade, easing: MOTION.easeExit, fill: "forwards" });
  await fade.finished;
  row.style.overflow = "hidden";
  const collapse = row.animate([{ height }, { height: "0px" }], { duration: MOTION.rowCollapse, easing: MOTION.easeMove, fill: "forwards" });
  await collapse.finished;
  // Still in the list a second later (the save failed, the filter changed): show it again.
  setTimeout(() => {
    fade.cancel();
    collapse.cancel();
    row.style.pointerEvents = "";
    row.style.overflow = "";
  }, 1000);
}
