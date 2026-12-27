import { ICONS, type IconProp } from "./icons";
import { useT } from "../../i18n/useT";
import { IconButton } from "./IconButton";
import { Button } from "./Button";
import { useExitFade } from "./exitFade";
import { SURFACE_FILL } from "./tokens";

interface BulkAction {
  label: string;
  /** A lucide component (Button draws it at 12px) or an element. */
  icon?: IconProp;
  onClick: () => void;
  danger?: boolean;
}

interface Props {
  count: number;
  actions: BulkAction[];
  onClear: () => void;
}

/** Render it last in the element that scrolls (the page, or a page's own list). */
export function BulkActionBar({ count, actions, onClear }: Props) {
  const t = useT();
  const ref = useExitFade<HTMLDivElement>("bar");
  if (count === 0) return null;

  return (
    <>
    {/* Room at the end of the page, so its last rows can scroll clear of the bar. */}
    <div data-bulk-room aria-hidden="true" className="h-15 shrink-0" />
    {/* The surface without its border, as before: the shadow alone lifts the bar. */}
    <div ref={ref} className={`${SURFACE_FILL} shadow-menu fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 px-4 py-2.5 bulk-bar-animate`}>
      <span className="text-sm font-medium whitespace-nowrap">
        {count} {t.selected}
      </span>
      <div className="w-px h-5 bg-[var(--color-border-divider)]" />
      {actions.map((action, i) => (
        <Button
          key={i}
          variant={action.danger ? "danger" : "secondary"}
          icon={action.icon}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ))}
      <IconButton icon={ICONS.close} label={t.cancel} onClick={onClear} />
    </div>
    </>
  );
}
