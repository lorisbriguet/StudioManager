import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useTabStore } from "../stores/tab-store";

/** Names the active tab after the record its page shows, once that has loaded. */
export function useTabName(name: string | null | undefined) {
  const { pathname } = useLocation();
  const updateActiveTab = useTabStore((s) => s.updateActiveTab);
  useEffect(() => {
    if (name) updateActiveTab(pathname, name);
  }, [name, pathname, updateActiveTab]);
}
