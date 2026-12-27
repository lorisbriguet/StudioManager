import { useState } from "react";
import type { SelectOption } from "../../types/workload";
import { TAG_COLOR_NAMES } from "../../lib/tagColors";
import { useT } from "../../i18n/useT";
import { Popover, MenuItem, Tag, Input, ICONS, ICON_SIZE } from "../ui";

interface Props {
  options: SelectOption[];
  value: string[];
  multi?: boolean;
  onChange: (value: string[]) => void;
  onOptionsChange?: (options: SelectOption[]) => void;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
}

export function SelectTagPicker({
  options,
  value,
  multi = false,
  onChange,
  onOptionsChange,
  onClose,
  anchorRef,
}: Props) {
  const t = useT();
  const [search, setSearch] = useState("");

  const filtered = options.filter((o) =>
    o.value.toLowerCase().includes(search.toLowerCase())
  );

  const toggle = (optValue: string) => {
    if (multi) {
      const next = value.includes(optValue)
        ? value.filter((v) => v !== optValue)
        : [...value, optValue];
      onChange(next);
    } else {
      onChange(value.includes(optValue) ? [] : [optValue]);
      onClose();
    }
  };

  const createOption = () => {
    const trimmed = search.trim();
    if (!trimmed || options.some((o) => o.value === trimmed)) return;
    const color = TAG_COLOR_NAMES[options.length % TAG_COLOR_NAMES.length];
    const newOpt: SelectOption = { value: trimmed, color };
    onOptionsChange?.([...options, newOpt]);
    onChange([...value, trimmed]);
    setSearch("");
  };

  return (
    <Popover anchor={anchorRef} onClose={onClose} padding="none" className="w-52 overflow-hidden">
      <div className="p-1.5">
        <Input
          data-autofocus
          icon={ICONS.search}
          aria-label={t.search_or_create}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && search.trim() && filtered.length === 0) {
              createOption();
            }
          }}
          placeholder={t.search_or_create}
        />
      </div>
      <div className="max-h-48 overflow-y-auto px-1 pb-1">
        {filtered.map((opt) => {
          const selected = value.includes(opt.value);
          return (
            <MenuItem
              key={opt.value}
              selected={selected}
              aria-pressed={selected}
              trailing={selected && <ICONS.close size={ICON_SIZE.control} />}
              onClick={() => toggle(opt.value)}
            >
              <Tag name={opt.value} color={opt.color} />
            </MenuItem>
          );
        })}
        {search.trim() && !options.some((o) => o.value === search.trim()) && (
          <MenuItem icon={ICONS.add} onClick={createOption}>
            {t.create} &quot;{search.trim()}&quot;
          </MenuItem>
        )}
      </div>
    </Popover>
  );
}
