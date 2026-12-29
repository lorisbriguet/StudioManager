import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHook, cleanup, act } from "@testing-library/react";
import { useWindowTheme } from "./useWindowTheme";
import { useAppStore } from "../stores/app-store";
import { getThemeById } from "../lib/themes";
import { webviewBackgrounds, windowThemes } from "../__mocks__/tauri-api";

afterEach(() => {
  cleanup();
  windowThemes.length = 0;
  webviewBackgrounds.length = 0;
});

describe("useWindowTheme", () => {
  it("gives the native title bar the theme's mode at launch and on every change", () => {
    useAppStore.getState().setTheme("nord");
    renderHook(() => useWindowTheme());
    expect(windowThemes).toEqual(["dark"]);
    act(() => useAppStore.getState().setTheme("sand"));
    expect(windowThemes).toEqual(["dark", "light"]);
  });

  // macOS paints the title bar with the web view's background (macOS 27).
  it("gives the web view the theme's background at launch and on every change", () => {
    const bg = (id: string) => getThemeById(id)?.colors.bg;
    useAppStore.getState().setTheme("nord");
    renderHook(() => useWindowTheme());
    expect(webviewBackgrounds).toEqual([bg("nord")]);
    act(() => useAppStore.getState().setTheme("rose-pine"));
    act(() => useAppStore.getState().setTheme("sand"));
    expect(webviewBackgrounds).toEqual([bg("nord"), bg("rose-pine"), bg("sand")]);
  });

  it("the window is allowed to change its theme", () => {
    const caps = JSON.parse(readFileSync(resolve(__dirname, "../../src-tauri/capabilities/default.json"), "utf8"));
    expect(caps.permissions).toContain("core:window:allow-set-theme");
    expect(caps.permissions).toContain("core:webview:allow-set-webview-background-color");
  });
});
