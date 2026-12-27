import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useExitFade } from "./exitFade";

/**
 * Tooltip — a short hint on hover or keyboard focus. See DESIGN-SYSTEM.md, "Tooltip".
 * Replaces the native `title` attribute (slow, unstyled, no dark mode).
 *
 *   <Tooltip content={t.open_full_page}><span …>{truncatedText}</span></Tooltip>   (an icon link is IconButton `to`)
 *
 *   <Tooltip content={path} whenCut><span className="truncate">{path}</span></Tooltip>   (only when the text does not fit)
 *
 * It stays open while the pointer is over the bubble. IconButton shows its `label` this way already. No wrapper element: the
 * handlers go on the child, the bubble renders on <body>.
 */

/** The first tooltip waits; the next one opens at once while it is still there. */
const DELAY = 400;
/** After the pointer leaves: time to reach the next control, or the bubble. */
const GRACE = 100;

/** Closes the tooltip that is open, if any: there is only one at a time. */
let hideOpen: (() => void) | null = null;

/** Text that does not fit its element: an ellipsis, or lines clamped away. */
const isCut = (el: HTMLElement) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;

/** The bubble is portalled, but React events still reach the trigger's ancestors: a click on it is not one on their row. */
const stop = (e: MouseEvent) => e.stopPropagation();

export function useTooltip(content: ReactNode, { side = "top" as "top" | "bottom", whenCut = false } = {}) {
  const id = useId();
  const anchor = useRef<HTMLElement | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const setBubble = useExitFade("popover", bubble);
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);
  const show = useCallback((el: HTMLElement, now = false) => {
    if (whenCut && !isCut(el)) return;
    anchor.current = el;
    window.clearTimeout(timer.current);
    const other = hideOpen !== null && hideOpen !== hide;
    if (other) hideOpen?.();
    if (now || other) setOpen(true);
    else timer.current = window.setTimeout(() => setOpen(true), DELAY);
  }, [hide, whenCut]);
  const leave = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(hide, GRACE);
  }, [hide]);
  const stay = useCallback(() => window.clearTimeout(timer.current), []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !anchor.current || !bubble.current) return;
    const r = anchor.current.getBoundingClientRect();
    const b = bubble.current;
    const m = 6;
    const left = Math.max(m, Math.min(r.left + r.width / 2 - b.offsetWidth / 2, window.innerWidth - b.offsetWidth - m));
    const above = r.top - b.offsetHeight - m;
    const below = r.bottom + m;
    const top = side === "top" ? (above >= m ? above : below) : below + b.offsetHeight > window.innerHeight - m ? above : below;
    // Placed straight on the element, not through state: a state update means a second render,
    // and WebKit can paint the first one (where the bubble was mounted) before it. Same as Popover.
    b.style.top = `${top}px`;
    b.style.left = `${left}px`;
    b.style.opacity = "";
    b.classList.add("animate-popover");
  }, [open, side, content]);

  useEffect(() => {
    if (!open) return;
    hideOpen = hide;
    return () => {
      if (hideOpen === hide) hideOpen = null;
    };
  }, [open, hide]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    const onScroll = () => hide();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, hide]);

  const triggerProps = {
    "aria-describedby": open ? id : undefined,
    onMouseEnter: (e: MouseEvent<HTMLElement>) => show(e.currentTarget),
    onMouseLeave: leave,
    onMouseDown: hide,
    onFocus: (e: FocusEvent<HTMLElement>) => {
      // keyboard focus only: a click also focuses, and must not pop a hint
      if (e.currentTarget.matches(":focus-visible")) show(e.currentTarget, true);
    },
    onBlur: hide,
  };

  const element =
    open && content
      ? createPortal(
          <div
            ref={setBubble}
            id={id}
            role="tooltip"
            onMouseEnter={stay}
            onMouseLeave={leave}
            onMouseDown={stop}
            onClick={stop}
            onContextMenu={stop}
            // `transition-none`: the position is set directly and must never glide.
            className="fixed z-[70] max-w-60 px-2 py-1 rounded-md text-xs leading-snug text-[var(--color-bg)] bg-[var(--color-text)] shadow-menu transition-none"
            // Until placed (before the first paint): far off screen and transparent, never at 0,0.
            style={{ top: -9999, left: -9999, opacity: 0 }}
          >
            {content}
          </div>,
          document.body
        )
      : null;

  return { triggerProps, element };
}

type TriggerProps = ReturnType<typeof useTooltip>["triggerProps"];

/** Wrap one element; its own handlers still run. */
export function Tooltip({
  content,
  side,
  whenCut,
  children,
}: {
  content: ReactNode;
  side?: "top" | "bottom";
  /** Only when the element's text is cut (truncate, line-clamp): the full text. */
  whenCut?: boolean;
  children: ReactElement<Partial<TriggerProps> & { "aria-label"?: string }>;
}) {
  const tip = useTooltip(content, { side, whenCut });
  const own = children.props;
  // A tooltip repeating the element's name (an IconButton's label) is not a
  // description: linking it would make screen readers say it twice.
  const repeatsName = typeof content === "string" && content === own["aria-label"];
  const merged: Partial<TriggerProps> = {
    "aria-describedby": (repeatsName ? undefined : tip.triggerProps["aria-describedby"]) ?? own["aria-describedby"],
  };
  for (const key of ["onMouseEnter", "onMouseLeave", "onMouseDown", "onFocus", "onBlur"] as const) {
    const a = tip.triggerProps[key] as (e: never) => void;
    const b = own[key] as ((e: never) => void) | undefined;
    (merged as Record<string, unknown>)[key] = (e: never) => {
      a(e);
      b?.(e);
    };
  }
  return (
    <>
      {cloneElement(children, merged)}
      {tip.element}
    </>
  );
}
