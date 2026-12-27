import { useCallback, useState } from "react";

/** Below this width of the content area (window minus sidebar and padding), tables drop details. */
export const NARROW_CONTENT = 960;

/**
 * Whether an element is narrower than `below`: `const [ref, narrow] = useNarrow<HTMLDivElement>()`.
 * Watches the element, not the window, so an open sidebar or side peek counts.
 */
export function useNarrow<T extends HTMLElement>(below = NARROW_CONTENT) {
  const [narrow, setNarrow] = useState(false);
  const ref = useCallback((el: T | null) => {
    if (!el) return;
    const read = () => { if (el.clientWidth > 0) setNarrow(el.clientWidth < below); };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [below]);
  return [ref, narrow] as const;
}
