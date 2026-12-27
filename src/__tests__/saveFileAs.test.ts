import { describe, it, expect, vi, beforeEach } from "vitest";

const { save, writeFile } = vi.hoisted(() => ({ save: vi.fn(), writeFile: vi.fn(async () => {}) }));
// The dialog and fs plugins are one module here (vitest.config.ts aliases both).
vi.mock("@tauri-apps/plugin-fs", async (orig) => ({ ...(await orig<object>()), save, writeFile }));

import { saveFileAs } from "../lib/saveFileAs";

beforeEach(() => {
  save.mockReset();
  writeFile.mockClear();
});

// A download from the web view asked macOS for the Downloads folder, and the
// app could not quit while that question was open. A save dialog asks nothing.
describe("saveFileAs", () => {
  it("offers the name and writes where the user chose", async () => {
    save.mockResolvedValue("/picked/a.pdf");
    const bytes = new Uint8Array([1, 2]);
    await expect(saveFileAs("a.pdf", bytes)).resolves.toBe(true);
    expect(save).toHaveBeenCalledWith({ defaultPath: "a.pdf", filters: [{ name: "PDF", extensions: ["pdf"] }] });
    expect(writeFile).toHaveBeenCalledWith("/picked/a.pdf", bytes);
  });

  it("writes nothing when the dialog is cancelled", async () => {
    save.mockResolvedValue(null);
    await expect(saveFileAs("a.pdf", new Uint8Array())).resolves.toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it("writes text as UTF-8, with the file's own type in the dialog", async () => {
    save.mockResolvedValue("/picked/w.csv");
    await saveFileAs("w.csv", "Tâche");
    expect(save).toHaveBeenCalledWith({ defaultPath: "w.csv", filters: [{ name: "CSV", extensions: ["csv"] }] });
    expect(writeFile).toHaveBeenCalledWith("/picked/w.csv", new TextEncoder().encode("Tâche"));
  });
});
