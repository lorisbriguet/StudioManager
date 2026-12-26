import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useAppStore } from "../stores/app-store";

/**
 * Draws the native title bar dark or light with the chosen theme. Without it
 * the bar follows the Mac's appearance, white above a dark theme.
 */
export function useWindowTheme(): void {
  const dark = useAppStore((s) => s.darkMode);
  useEffect(() => {
    // Cosmetic only: never let a rejected promise surface as an error.
    getCurrentWindow().setTheme(dark ? "dark" : "light").catch(() => {});
  }, [dark]);
}
