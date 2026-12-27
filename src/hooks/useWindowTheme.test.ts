import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHook, cleanup, act } from "@testing-library/react";
import { useWindowTheme } from "./useWindowTheme";
import { useAppStore } from "../stores/app-store";
import { windowThemes } from "../__mocks__/tauri-api";

afterEach(() => {
  cleanup();
  windowThemes.length = 0;
});

describe("useWindowTheme", () => {
  it("gives the native title bar the theme's mode at launch and on every change", () => {
    useAppStore.getState().setTheme("nord");
    renderHook(() => useWindowTheme());
    expect(windowThemes).toEqual(["dark"]);
    act(() => useAppStore.getState().setTheme("sand"));
    expect(windowThemes).toEqual(["dark", "light"]);
  });

  it("the window is allowed to change its theme", () => {
    const caps = JSON.parse(readFileSync(resolve(__dirname, "../../src-tauri/capabilities/default.json"), "utf8"));
    expect(caps.permissions).toContain("core:window:allow-set-theme");
  });
});
