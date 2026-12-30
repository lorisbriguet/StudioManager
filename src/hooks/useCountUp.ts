import { useState, useEffect, useRef } from "react";
import { prefersReducedMotion } from "../lib/motion";

/**
 * Animates a number from 0 to `target` over `duration` ms. A new target
 * starts from the number on screen, also in the middle of an animation.
 * Returns the current animated value. Respects reduce-motion.
 */
export function useCountUp(target: number, duration = 600): number {
  const [value, setValue] = useState(0);
  // The number on screen, whichever way it got there.
  const shown = useRef(0);

  useEffect(() => {
    const show = (n: number) => {
      shown.current = n;
      setValue(n);
    };
    if (prefersReducedMotion()) {
      // Reduced motion: jump straight to the target, on the next frame.
      const raf = requestAnimationFrame(() => show(target));
      return () => cancelAnimationFrame(raf);
    }

    const start = shown.current;
    const diff = target - start;
    if (diff === 0) return;

    const startTime = performance.now();
    let raf: number;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      show(progress < 1 ? start + diff * eased : target);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}
