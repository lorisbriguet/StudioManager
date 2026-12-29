import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { windowTheme } from "../lib/showMainWindow";
import { useAppStore } from "../stores/app-store";

/**
 * Draws the native title bar dark or light with the chosen theme. Without it
 * the bar follows the Mac's appearance, white above a dark theme.
 */
export function useWindowTheme(): void {
  const dark = useAppStore((s) => s.darkMode);
  const themeId = useAppStore((s) => s.themeId);
  useEffect(() => {
    // Cosmetic only: never let a rejected promise surface as an error.
    getCurrentWindow().setTheme(dark ? "dark" : "light").catch(() => {});
  }, [dark]);
  useEffect(() => {
    // macOS 27 paints the bar with the web view's own background, which is
    // the white of tauri.conf.json until it is set.
    getCurrentWebview().setBackgroundColor(windowTheme().background).catch(() => {});
  }, [themeId]);
}
