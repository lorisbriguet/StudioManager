import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { ICON_SIZE, renderIcon, type IconProp } from "./icons";

/**
 * ListRow — a row that opens or picks something, in a list that is not a table
 * (a project's invoices, linked articles, services). See DESIGN-SYSTEM.md, "List rows".
 *
 *   <ListRow icon={ICONS.wikiArticle} onClick={open}><span className="truncate">{title}</span> …</ListRow>
 *   <ListRow action={<IconButton size="xs" reveal … />} onClick={open}>…</ListRow>   a second button beside it
 *   <ListRow fill icon={ICONS.invoice} onClick={create}>{label}</ListRow>             a filled tile
 *
 * A row in a floating panel is a MenuItem; a data row is a Table.Row.
 */
interface ListRowProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** A lucide component (drawn muted, at 14px) or an element. */
  icon?: IconProp;
  selected?: boolean;
  /** A resting fill, for a row that stands alone. */
  fill?: boolean;
  /** A control at the right end, outside the row's button. The row is its `group`, for `reveal`. */
  action?: ReactNode;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function ListRow({ icon, selected = false, fill = false, action, children, className = "", type = "button", ...props }: ListRowProps) {
  const tone = selected
    ? "bg-accent-tint"
    : `${fill ? "bg-[var(--color-input-bg)]" : ""} ${props.disabled ? "" : "hover:bg-[var(--color-hover-row)]"}`;
  const look = `rounded-md transition-colors ${tone} ${className}`;
  const button = (
    <button
      type={type}
      aria-current={selected || undefined}
      className={`flex items-center gap-2 min-h-8 min-w-0 px-2 py-1.5 text-sm text-left focus-accent disabled:opacity-50 disabled:cursor-not-allowed ${
        action ? "flex-1 rounded-md" : `w-full ${look}`
      }`}
      {...props}
    >
      {icon != null && icon !== false && (
        <span className="w-4 h-4 flex items-center justify-center shrink-0 text-muted">{renderIcon(icon, ICON_SIZE.menu)}</span>
      )}
      {children}
    </button>
  );
  if (!action) return button;
  return (
    <div className={`group flex items-center gap-1 pr-2 ${look}`}>
      {button}
      {action}
    </div>
  );
}
