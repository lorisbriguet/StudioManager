/** A sidebar label that stays in place while the width moves: out in the first 80 ms, back once the width has landed. */
export const collapseFade = (shown: boolean) =>
  `transition-opacity duration-instant ${shown ? "opacity-100 delay-normal" : "opacity-0"}`;
