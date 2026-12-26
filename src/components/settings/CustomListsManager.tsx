import { useState } from "react";
import { notify } from "../../lib/notify";
import { undoableFromStore, undoTop } from "../../lib/undo";
import { ListChecks } from "lucide-react";
import { useT } from "../../i18n/useT";
import { useCustomLists, useCustomListItems, useCreateCustomList, useUpdateCustomList, useDeleteCustomList, useSetCustomListItems } from "../../db/hooks/useCustomLists";
import { AddRow, Button, ICONS, IconButton, InlineRename, FormActions, FORM_GAP, EmptyState } from "../ui";
import { navItemClass } from "../ui/NavItem";
import { OptionsEditor } from "../shared/OptionsEditor";
import { useChanged } from "../../hooks/useChanged";

export function CustomListsManager() {
  const t = useT();
  const { data: lists } = useCustomLists();
  const createList = useCreateCustomList();
  const updateList = useUpdateCustomList();
  const deleteList = useDeleteCustomList();
  const setItems = useSetCustomListItems();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const { data: items } = useCustomListItems(selectedId);

  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [addingList, setAddingList] = useState(false);

  // Local editable items for the selected list
  const toLocal = (list: typeof items) => (list ?? []).map((i) => ({ value: i.value, color: i.color ?? "gray" }));
  const [localItems, setLocalItems] = useState<{ value: string; color: string }[]>(() => toLocal(items));
  const [dirty, setDirty] = useState(false);

  // Sync local items when selection or remote items change
  if (useChanged(items, selectedId)) {
    setLocalItems(toLocal(items));
    setDirty(false);
  }

  // A failed mutation is already reported by the mutation cache: the catches
  // only keep the rejection from going unhandled.
  // No catch here: AddRow keeps the typed name when the promise rejects (and
  // swallows the rejection), so a failed create can be retried.
  const handleCreateList = async (name: string) => {
    const id = await createList.mutateAsync(name);
    setAddingList(false);
    setSelectedId(id);
    notify.success(t.list_created);
  };

  // No question: Undo puts the list and its items back.
  const handleDeleteList = async (id: number) => {
    const before = undoTop();
    try {
      await deleteList.mutateAsync(id);
    } catch {
      return; // reported by the mutation
    }
    if (selectedId === id) setSelectedId(null);
    undoableFromStore(t.list_deleted, before);
  };

  const commitRename = async (id: number, name: string) => {
    try {
      await updateList.mutateAsync({ id, name });
      setRenamingId(null);
    } catch {
      // reported by the mutation
    }
  };

  const saveItems = async () => {
    if (selectedId === null) return;
    await setItems.mutateAsync({ listId: selectedId, items: localItems });
    setDirty(false);
    notify.success(t.list_saved);
  };

  const allLists = lists ?? [];

  return (
    <div className="flex gap-6 min-h-[320px]">
      {/* Left: list of custom lists */}
      <div className="w-48 shrink-0 border-r border-[var(--color-border-divider)] pr-4">
        <div className="space-y-px">
          {allLists.length === 0 && !addingList && (
            <EmptyState size="sm" message={t.no_lists} />
          )}
          {allLists.map((list) => (
            <div key={list.id} className={`${navItemClass({ active: selectedId === list.id })} group cursor-pointer`}>
              {renamingId === list.id ? (
                <InlineRename
                  value={list.name}
                  label={t.rename}
                  onSave={(name) => commitRename(list.id, name)}
                  onCancel={() => setRenamingId(null)}
                  className="flex-1 text-xs"
                />
              ) : (
                <>
                  <button
                    type="button"
                    aria-current={selectedId === list.id ? "true" : undefined}
                    className="flex-1 min-w-0 rounded text-left text-xs truncate focus-accent"
                    onClick={() => setSelectedId(list.id)}
                    onDoubleClick={() => setRenamingId(list.id)}
                  >
                    {list.name}
                  </button>
                  <IconButton icon={ICONS.edit} label={t.rename} size="xs" tone="accent" reveal onClick={() => setRenamingId(list.id)} />
                </>
              )}
              <IconButton icon={ICONS.delete} label={t.delete} size="xs" tone="danger" reveal onClick={() => handleDeleteList(list.id)} />
            </div>
          ))}
        </div>
        {addingList ? (
          <AddRow
            className="mt-2"
            placeholder={t.list_name}
            buttonLabel={t.create}
            onAdd={handleCreateList}
            onKeyDown={(e) => { if (e.key === "Escape") setAddingList(false); }}
            autoFocus
          />
        ) : (
          <Button
            type="button"
            variant="link"
            icon={ICONS.add}
            onClick={() => setAddingList(true)}
            className="mt-2 w-full px-2 py-1"
          >
            {t.new_list}
          </Button>
        )}
      </div>

      {/* Right: items for selected list */}
      <div className="flex-1">
        {selectedId === null ? (
          allLists.length > 0 && <EmptyState size="sm" icon={ListChecks} message={t.select_list_to_edit} />
        ) : (
          <div className={`flex flex-col ${FORM_GAP}`}>
            <OptionsEditor
              options={localItems}
              onChange={(next) => {
                setLocalItems(next.map((i) => ({ value: i.value, color: i.color ?? "gray" })));
                setDirty(true);
              }}
              addLabel={t.new_list_item}
            />
            {dirty && (
              <FormActions>
                <Button variant="primary" onClick={saveItems}>
                  {t.save}
                </Button>
              </FormActions>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
