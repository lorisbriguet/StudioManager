import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { confirmIfDirty } from "../lib/dirty-guard";
import { useTabStore } from "../stores/tab-store";

/**
 * "Open in new tab": opens the tab and shows its page (after asking, when the
 * current page holds unsaved changes). The store's own `openTab` only adds the
 * tab. `name` is a record's name; without it the tab shows its page's title.
 */
export function useOpenTab() {
  const navigate = useNavigate();
  return useCallback(
    async (path: string, name?: string) => {
      if (!(await confirmIfDirty(path))) return;
      useTabStore.getState().openTab(path, name);
      navigate(path);
    },
    [navigate]
  );
}
