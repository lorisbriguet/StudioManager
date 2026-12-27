import type { ReactNode } from "react";
import { Button, Card, EmptyState, ListRow, type IconProp } from "../ui";
import { useT } from "../../i18n/useT";

export interface LinkPickerItem {
  id: number | string;
  /** A lucide component, drawn at 14px (muted) like a menu row's icon. */
  icon: IconProp;
  label: ReactNode;
  /** Right-aligned content (tags, a URL); it brings its own classes. */
  trailing?: ReactNode;
  onPick: () => void;
}

/**
 * The inline "link an existing item" box of a project block (wiki articles,
 * resources): an inset Card with a scrolling list and a Cancel link.
 */
export function LinkPicker({
  items,
  emptyMessage,
  onCancel,
}: {
  items: LinkPickerItem[];
  emptyMessage: string;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <Card tone="inset" padding="sm" className="mt-2">
      {items.length === 0 ? (
        <EmptyState size="sm" message={emptyMessage} />
      ) : (
        <div className="max-h-32 overflow-y-auto">
          {items.map((item) => (
            <ListRow key={item.id} icon={item.icon} onClick={item.onPick}>
              {item.label}
              {item.trailing}
            </ListRow>
          ))}
        </div>
      )}
      <Button variant="link" onClick={onCancel} className="mt-1 text-muted hover:text-accent-text">
        {t.cancel}
      </Button>
    </Card>
  );
}
