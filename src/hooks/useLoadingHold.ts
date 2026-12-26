import { useEffect, useState } from "react";
import { MOTION } from "../lib/motion";
import { useChanged } from "./useChanged";

/**
 * Whether to show the loading state, so that it never flashes: a load that ends
 * before the skeleton appears (`loading-appear`, 180 ms) goes straight to the
 * content; a skeleton that did appear stays at least 300 ms. `seen` is true once
 * it has been on screen, for the content to fade in after it.
 */
export function useLoadingHold(loading: boolean): { show: boolean; seen: boolean } {
  const [seen, setSeen] = useState(false);
  const [held, setHeld] = useState(false);
  if (useChanged(loading) && loading) {
    setSeen(false);
    setHeld(false);
  }
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => {
      setSeen(true);
      setHeld(true);
    }, MOTION.loadingDelay);
    return () => clearTimeout(timer);
  }, [loading]);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(false), MOTION.loadingMin);
    return () => clearTimeout(timer);
  }, [held]);
  return { show: loading || held, seen };
}
