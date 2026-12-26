import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";

/**
 * EditTrigger — a value that turns into a field (a task title, a table cell).
 * See DESIGN-SYSTEM.md, "Inputs". Show it while not editing, and an
 * InlineRename or an Input in its place while editing.
 *
 *   <EditTrigger onEdit={() => setEditing(true)} className="flex-1 text-sm">{task.title}</EditTrigger>
 *   <EditTrigger on="click" label={`${column.name}: ${value}`} onEdit={…}>{value}</EditTrigger>
 *
 * A double-click opens it (a single click with on="click"); so do Enter,
 * Space and F2 when it has keyboard focus, and a screen reader's press.
 * A span with the button role, not a <button>: long text wraps and can be
 * selected as before.
 */
interface EditTriggerProps extends Omit<HTMLAttributes<HTMLSpanElement>, "onClick" | "onDoubleClick" | "role" | "tabIndex"> {
  onEdit: () => void;
  on?: "click" | "dblclick";
  /** Accessible name, when the text alone doesn't say what it is (an empty cell, a number). */
  label?: string;
  children: ReactNode;
}

export function EditTrigger({ onEdit, on = "dblclick", label, className = "", children, ...rest }: EditTriggerProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " " && e.key !== "F2")) return;
    // Taken: the list around it (Enter opens the focused row) must not act on it too.
    e.preventDefault();
    onEdit();
  };
  return (
    <span
      {...rest}
      role="button"
      tabIndex={0}
      aria-label={label}
      // detail 0: no mouse behind the click, so a screen reader's press.
      onClick={(e) => (on === "click" || e.detail === 0) && onEdit()}
      onDoubleClick={on === "dblclick" ? onEdit : undefined}
      onKeyDown={onKeyDown}
      className={`rounded ${className}`}
    >
      {children}
    </span>
  );
}
