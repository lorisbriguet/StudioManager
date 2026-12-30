import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from "react";
import { Link, type To } from "react-router-dom";
import { Tooltip } from "./Tooltip";
import type { LucideIcon } from "lucide-react";
import { ICON_SIZE } from "./icons";

/**
 * IconButton — a button that is only an icon (edit, delete, close, more).
 * See DESIGN-SYSTEM.md, "Icon buttons".
 *
 *   <IconButton icon={Pencil} label={t.edit} onClick={edit} />                     sm: 28px, icon 14
 *   <IconButton icon={Trash2} label={t.delete} size="xs" tone="danger" reveal />  xs: 20px, icon 12 (rows)
 *   <IconButton icon={X} label={t.remove} size="xs" reveal="task" />             named group: group/task
 *   <IconButton icon={ChevronRight} label={t.expand} size="xs"
 *     iconClassName={`transition-transform ${open ? "rotate-90" : ""}`} />
 *   <IconButton to={`/invoices/${id}`} icon={ICONS.preview} label={t.preview} />   a router Link
 *   <IconButton href={url} target="_blank" icon={ICONS.openExternal} label={t.open} />  an <a>
 *   <IconButton icon={ICONS.close} label={t.remove} size="xs" floating />           on a thumbnail's corner
 *
 * Two sizes, each a fixed square with a fixed icon, so padding is never set
 * by hand: sm = 28px box (the height of every control) around a 14px icon;
 * xs = 20px box around a 12px icon, for table rows and lists (its click
 * area is 24px: `hit-area`).
 * `label` is required: it becomes the aria-label and the hover Tooltip
 * (pass `title` to show a different hint).
 * `reveal` hides the button until its row is hovered (the nearest `group`,
 * or a named one: reveal="task" → group/task) or it has keyboard focus.
 * `floating` pins a round button on its `relative` parent's top-right
 * corner, on a surface with a border (remove an attachment's thumbnail).
 */

type Tone = "default" | "danger" | "accent";
type Size = "xs" | "sm";
/** Named hover groups used by rows in the app (group/task, group/row…). */
export type RevealGroup = true | "row" | "task" | "sub" | "item" | "col";

interface IconButtonBase {
  icon: LucideIcon;
  label: string;
  tone?: Tone;
  size?: Size;
  /** Show only on hover of the row: `true` = nearest `group`, or a named group ("task" → group/task). */
  reveal?: RevealGroup | false;
  /** Pressed / open state, visual only (an open menu's trigger). For a toggle use `pressed`. */
  active?: boolean;
  /** A toggle button: sets aria-pressed (true/false) and draws the active look when true. */
  pressed?: boolean;
  /** Coloured at rest, not only on hover: a running timer (danger), a confirm check (accent). */
  color?: "danger" | "accent";
  /** Classes on the icon itself, e.g. a rotating expand chevron. */
  iconClassName?: string;
  /**
   * Round, on a bordered surface, pinned over the top-right corner of its
   * `relative` parent (remove a thumbnail). No positioning classes to add.
   */
  floating?: boolean;
}

type ButtonProps = IconButtonBase &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { to?: undefined; href?: undefined; ref?: Ref<HTMLButtonElement> };
/** A router link that looks like an IconButton (open a record). */
type RouterLinkProps = IconButtonBase &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "href"> & { to: To; href?: undefined; replace?: boolean; state?: unknown; ref?: Ref<HTMLAnchorElement> };
/** A plain <a> (an external URL). */
type AnchorProps = IconButtonBase &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children"> & { href: string; to?: undefined; ref?: Ref<HTMLAnchorElement> };

type IconButtonProps = ButtonProps | RouterLinkProps | AnchorProps;

const SIZE: Record<Size, { box: string; radius: string; icon: number }> = {
  sm: { box: "w-7 h-7", radius: "rounded-md", icon: ICON_SIZE.menu },
  xs: { box: "w-5 h-5", radius: "rounded", icon: ICON_SIZE.control },
};

/** `floating`: a round chip over the parent's top-right corner. */
const FLOATING = "absolute -top-1.5 -right-1.5 rounded-full bg-[var(--color-surface)] border border-checkbox-border";

// Spelled out so Tailwind generates each one.
export const REVEAL_CLASSES: Record<"group" | Exclude<RevealGroup, true>, string> = {
  group: "opacity-0 group-hover:opacity-100",
  row: "opacity-0 group-hover/row:opacity-100",
  task: "opacity-0 group-hover/task:opacity-100",
  sub: "opacity-0 group-hover/sub:opacity-100",
  item: "opacity-0 group-hover/item:opacity-100",
  col: "opacity-0 group-hover/col:opacity-100",
};

/**
 * Hidden until its row is hovered (`true` = nearest `group`, or a named group)
 * or it has keyboard focus. Shared with DragHandle. A falsy value gives "".
 */
export function revealClass(reveal: RevealGroup | false | undefined): string {
  if (!reveal) return "";
  return `${REVEAL_CLASSES[reveal === true ? "group" : reveal]} focus-visible:opacity-100`;
}

/** The caller places the button itself: `relative` would win over its `absolute` and put it back in the flow. */
const PLACED = /(^| )(absolute|fixed|sticky)( |$)/;

const TONE: Record<Tone, string> = {
  default: "hover:text-[var(--color-text)] hover:bg-[var(--color-hover-row)] active:bg-overlay-hover",
  danger: "hover:text-[var(--color-danger-text)] hover:bg-[var(--color-danger-bg)] active:bg-overlay-hover",
  accent: "hover:text-accent-text hover:bg-[var(--color-hover-row)] active:bg-overlay-hover",
};

export function IconButton(allProps: IconButtonProps) {
  const {
    icon: Icon,
    label,
    tone = "default",
    size = "sm",
    reveal = false,
    active: activeProp = false,
    pressed,
    color,
    iconClassName,
    floating = false,
    className = "",
    title,
    ...props
  } = allProps;
  const active = activeProp || pressed === true;
  const cls = `inline-flex items-center justify-center shrink-0 transition-colors focus-accent disabled:opacity-50 disabled:pointer-events-none ${
        SIZE[size].box
      } ${floating ? FLOATING : `${PLACED.test(className) ? "" : "relative "}${SIZE[size].radius}`} ${size === "xs" ? "hit-area" : ""} ${
        active
          ? "text-[var(--color-text)] bg-[var(--color-hover-row)]"
          : color === "danger"
            ? "text-[var(--color-danger-text)]"
            : color === "accent"
              ? "text-accent-text"
              : "text-muted"
      } ${TONE[color ?? tone]} ${
        reveal ? `${revealClass(reveal)} aria-expanded:opacity-100` : ""
      } ${className}`;
  const icon = <Icon size={SIZE[size].icon} className={iconClassName} />;

  // Tooltip adds its hover/focus handlers and aria-describedby, and still runs the caller's.
  if (props.to !== undefined) {
    const { to, ...rest } = props as Omit<RouterLinkProps, keyof IconButtonBase>;
    return (
      <Tooltip content={title ?? label}>
        <Link to={to} aria-label={label} className={cls} {...rest}>
          {icon}
        </Link>
      </Tooltip>
    );
  }
  if (props.href !== undefined) {
    const rest = props as Omit<AnchorProps, keyof IconButtonBase>;
    return (
      <Tooltip content={title ?? label}>
        <a aria-label={label} className={cls} {...rest}>
          {icon}
        </a>
      </Tooltip>
    );
  }
  const { type = "button", ...rest } = props as Omit<ButtonProps, keyof IconButtonBase>;
  return (
    <Tooltip content={title ?? label}>
      <button type={type} aria-label={label} aria-pressed={pressed} className={cls} {...rest}>
        {icon}
      </button>
    </Tooltip>
  );
}
