import { describe, it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { EditTrigger, Table } from "../components/ui";
import { WorkloadCell } from "../components/workload/WorkloadCell";
import type { WorkloadColumn } from "../types/workload";

afterEach(cleanup);

describe("EditTrigger", () => {
  it("is a focusable button that opens the editor with Enter, Space or F2", () => {
    const onEdit = vi.fn();
    render(<EditTrigger onEdit={onEdit}>Poster</EditTrigger>);
    const el = screen.getByRole("button", { name: "Poster" });
    expect(el).toHaveAttribute("tabindex", "0");
    for (const key of ["Enter", " ", "F2"]) {
      // Taken: a list shortcut (Enter opens the row) must not act on it too.
      expect(fireEvent.keyDown(el, { key })).toBe(false);
    }
    expect(onEdit).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(el, { key: "a" });
    expect(onEdit).toHaveBeenCalledTimes(3);
  });

  it("opens on a double-click by default, not on a single mouse click", () => {
    const onEdit = vi.fn();
    render(<EditTrigger onEdit={onEdit}>Poster</EditTrigger>);
    fireEvent.click(screen.getByRole("button"), { detail: 1 });
    expect(onEdit).not.toHaveBeenCalled();
    fireEvent.doubleClick(screen.getByRole("button"));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("opens on a screen reader's press (a click with no mouse behind it)", () => {
    const onEdit = vi.fn();
    render(<EditTrigger onEdit={onEdit}>Poster</EditTrigger>);
    fireEvent.click(screen.getByRole("button"), { detail: 0 });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it("on=\"click\" opens on a single click", () => {
    const onEdit = vi.fn();
    render(<EditTrigger on="click" onEdit={onEdit}>12</EditTrigger>);
    fireEvent.click(screen.getByRole("button"), { detail: 1 });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe("workload cells by keyboard", () => {
  const col = (type: string) => ({ key: "c", name: "Notes", type, options: [{ value: "a", color: "blue" }] }) as unknown as WorkloadColumn;

  it.each([["text", "Draft"], ["number", 3]])("%s: Enter opens the field", (type, value) => {
    render(<WorkloadCell column={col(type)} value={value} allCells={{}} onChange={() => {}} />);
    const cell = screen.getByRole("button", { name: `Notes: ${value}` });
    fireEvent.keyDown(cell, { key: "Enter" });
    expect(screen.getByLabelText("Notes")).toHaveValue(value);
  });

  it("an empty cell is named by its column", () => {
    render(<WorkloadCell column={col("text")} value="" allCells={{}} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Notes" })).toBeInTheDocument();
  });

  it("select: Enter opens the picker", () => {
    render(<WorkloadCell column={col("select")} value="a" allCells={{}} onChange={() => {}} />);
    const cell = screen.getByRole("button", { name: "Notes: a" });
    expect(cell).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(cell, { key: "Enter" });
    expect(cell).toHaveAttribute("aria-expanded", "true");
  });
});

describe("Table.Row by keyboard", () => {
  const row = (props: Record<string, unknown>) =>
    render(<Table><Table.Body><Table.Row {...props}><Table.Td>Loupe <button type="button">Delete</button></Table.Td></Table.Row></Table.Body></Table>);

  it("a row that opens is a tab stop and opens on Enter", () => {
    const onOpen = vi.fn();
    row({ onOpen });
    const tr = screen.getByRole("row");
    expect(tr).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(tr, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("Enter on a control inside the row stays with the control", () => {
    const onOpen = vi.fn();
    row({ onOpen });
    fireEvent.keyDown(screen.getByRole("button", { name: "Delete" }), { key: "Enter" });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("a row that doesn't open, or that the list's arrow keys move through, is not a tab stop", () => {
    row({});
    expect(screen.getByRole("row")).not.toHaveAttribute("tabindex");
    cleanup();
    row({ onOpen: () => {}, "data-list-row": true });
    expect(screen.getByRole("row")).not.toHaveAttribute("tabindex");
  });
});

describe("double-click editors", () => {
  it("all go through EditTrigger, which has a keyboard way in", () => {
    const src = resolve(__dirname, "..");
    const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx") && !f.includes("__tests__"));
    // CustomListsManager: a click selects the list, so its rename also has a pencil (uiReviewSettingsFixes.test.tsx).
    const own = [join("components", "ui", "EditTrigger.tsx"), join("components", "settings", "CustomListsManager.tsx")];
    const raw = files.filter((f) => !own.includes(f) && /onDoubleClick=/.test(readFileSync(join(src, f), "utf8")));
    expect(raw).toEqual([]);
  });
});
