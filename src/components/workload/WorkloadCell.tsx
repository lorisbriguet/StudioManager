import { useState, useRef, useEffect, useCallback, memo } from "react";
import type { WorkloadColumn, SelectOption } from "../../types/workload";
import { SelectTagPicker } from "./SelectTagPicker";
import { evaluateFormula } from "../../lib/formulaEval";
import { Tag } from "../ui/Tag";

import { Checkbox, EditTrigger, Input } from "../ui";
import { useChanged } from "../../hooks/useChanged";
interface Props {
  column: WorkloadColumn;
  value: unknown;
  allCells: Record<string, unknown>;
  onChange: (value: unknown) => void;
  onOptionsChange?: (options: SelectOption[]) => void;
}

export const WorkloadCell = memo(function WorkloadCell({
  column,
  value,
  allCells,
  onChange,
  onOptionsChange,
}: Props) {
  switch (column.type) {
    case "text":
    case "link": // "link" is now just a text column (row IS the task)
      return (
        <TextCell
          label={column.name}
          value={(value as string) ?? ""}
          onChange={onChange}
        />
      );
    case "number":
      return (
        <NumberCell label={column.name} value={value as number | undefined} onChange={onChange} />
      );
    case "checkbox":
      return (
        <CheckboxCell label={column.name} value={!!value} onChange={onChange} />
      );
    case "select":
    case "multi_select":
      return (
        <SelectCell
          label={column.name}
          multi={column.type === "multi_select"}
          options={column.options ?? []}
          value={normalizeSelectValue(value, column.type === "multi_select")}
          onChange={onChange}
          onOptionsChange={onOptionsChange}
        />
      );
    case "formula":
      return <FormulaCell formula={column.formula ?? ""} cells={allCells} />;
    default:
      return <span className="text-sm text-muted">-</span>;
  }
});

function normalizeSelectValue(value: unknown, multi: boolean): string[] {
  if (Array.isArray(value)) return value as string[];
  if (typeof value === "string" && value) return [value];
  if (!multi && value) return [String(value)];
  return [];
}

/** A cell's accessible name: its column, then its value. */
const cellName = (column: string, value: string) => (value ? `${column}: ${value}` : column);

// ── Text Cell ──────────────────────────────────────────────

function TextCell({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  // Start from the saved value when editing begins, or when it changes meanwhile.
  if (useChanged(editing, value) && editing) setDraft(value);
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing, value]);

  const commit = useCallback(() => {
    setEditing(false);
    if (draft.trim() !== value) onChange(draft.trim());
  }, [draft, value, onChange]);

  if (editing) {
    return (
      <Input
        ref={inputRef}
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }

  return (
    <EditTrigger
      on="click"
      label={cellName(label, value)}
      onEdit={() => setEditing(true)}
      className="block text-sm cursor-text min-h-[28px] leading-[20px] py-1 break-words whitespace-pre-wrap"
    >
      {value || <span className="text-muted">&nbsp;</span>}
    </EditTrigger>
  );
}

// ── Number Cell ────────────────────────────────────────────

function NumberCell({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value ?? ""));
  const inputRef = useRef<HTMLInputElement>(null);

  // Start from the saved value when editing begins, or when it changes meanwhile.
  if (useChanged(editing, value) && editing) setDraft(String(value ?? ""));
  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing, value]);

  const commit = useCallback(() => {
    setEditing(false);
    const num = parseFloat(draft);
    if (!isNaN(num) && num !== value) onChange(num);
    else if (draft === "" && value !== undefined) onChange(0);
  }, [draft, value, onChange]);

  if (editing) {
    return (
      <Input
        ref={inputRef}
        numeric
        aria-label={label}
        step="any"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setEditing(false);
        }}
      />
    );
  }

  return (
    <EditTrigger
      on="click"
      label={cellName(label, value ? String(value) : "")}
      onEdit={() => setEditing(true)}
      className="block text-sm cursor-text text-right min-h-[28px] leading-[28px]"
    >
      {value !== undefined && value !== 0 ? value : <span className="text-muted">&nbsp;</span>}
    </EditTrigger>
  );
}

// ── Checkbox Cell ──────────────────────────────────────────

function CheckboxCell({
  label,
  value,
  onChange,
}: {
  /** The column's name: the checkbox's accessible name. */
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex justify-center items-center min-h-[28px]">
      <Checkbox
        checked={value}
        aria-label={label}
        onChange={() => onChange(!value)}
      />
    </div>
  );
}

// ── Select Cell ────────────────────────────────────────────

function SelectCell({
  label,
  multi,
  options,
  value,
  onChange,
  onOptionsChange,
}: {
  label: string;
  multi: boolean;
  options: SelectOption[];
  value: string[];
  onChange: (v: string | string[]) => void;
  onOptionsChange?: (options: SelectOption[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={anchorRef} className="relative min-h-[28px] flex items-center flex-wrap gap-1">
      <EditTrigger
        on="click"
        label={cellName(label, value.join(", "))}
        aria-expanded={open}
        aria-haspopup="dialog"
        onEdit={() => setOpen(!open)}
        className="flex flex-wrap gap-1 cursor-pointer min-w-[20px] min-h-[20px] flex-1"
      >
        {value.length === 0 && <span className="text-muted text-sm">&nbsp;</span>}
        {value.map((v) => {
          const opt = options.find((o) => o.value === v);
          return <Tag key={v} name={v} color={opt?.color ?? null} />;
        })}
      </EditTrigger>
      {open && (
        <SelectTagPicker
          options={options}
          value={value}
          multi={multi}
          onChange={(next) => {
            onChange(multi ? next : next[0] ?? "");
          }}
          onOptionsChange={onOptionsChange}
          onClose={() => setOpen(false)}
          anchorRef={anchorRef}
        />
      )}
    </div>
  );
}

// ── Formula Cell ───────────────────────────────────────────

function FormulaCell({
  formula,
  cells,
}: {
  formula: string;
  cells: Record<string, unknown>;
}) {
  const result = evaluateFormula(formula, cells);
  const isError = result === "#ERR";
  return (
    <span className={`block text-sm text-right min-h-[28px] leading-[28px] ${isError ? "text-[var(--color-danger-text)]" : "text-muted"}`}>
      {isError ? "#ERR" : result !== 0 ? result : <span className="text-muted">0</span>}
    </span>
  );
}

