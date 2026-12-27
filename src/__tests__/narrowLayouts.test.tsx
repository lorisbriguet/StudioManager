import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { LayoutItem } from "react-grid-layout";
import { twoColumnLayout } from "../stores/dashboard-store";
import { ExpensesPage } from "../pages/ExpensesPage";
import { MachinesTab } from "../components/upkeep/MachinesTab";
import { TimeEntriesManager } from "../components/settings/TimeEntriesManager";
import { SidePeek } from "../components/layout/SidePeek";
import { useAppStore } from "../stores/app-store";
import { uiLabels } from "../i18n/ui";
import { getDb } from "../db";
import { setSelectHandler } from "../__mocks__/tauri-sql";

vi.mock("../lib/pdfExtract", () => ({ extractPdfText: vi.fn(), extractImageText: vi.fn() }));

// 3-21: the app in a window about 1100px wide.

const t = uiLabels.EN;
const YEAR = new Date().getFullYear();

/** happy-dom measures nothing: every element is this wide. */
let width = 0;
const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeEach(async () => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
  await getDb();
  useAppStore.setState({ language: "EN" });
  setSelectHandler((sql) => {
    const flat = sql.replace(/\s+/g, " ");
    if (flat.includes("LOWER(supplier)") || flat.includes("GROUP BY supplier")) return [];
    if (flat.includes("FROM expenses")) {
      return [{ id: 1, reference: "EXP-0001", supplier: "ACME", category_code: "LO", invoice_date: `${YEAR}-01-10`, due_date: null, paid_date: null, amount: 42, currency: "CHF", exchange_rate: 1, original_amount: null, receipt_path: null, notes: "", created_at: "", updated_at: "" }];
    }
    if (flat.includes("FROM expense_categories")) return [{ code: "LO", name_fr: "Loyer", name_en: "Rent", pl_section: "operating", color: null }];
    if (flat.includes("FROM machines")) return [{ id: 1, name: "Printer", kind: "printer", location: "Back room", status: "working", notes: "" }];
    return [];
  });
});
afterEach(() => {
  setSelectHandler(null);
  cleanup();
  if (realWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", realWidth);
  else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  localStorage.removeItem("peekWidth");
  vi.restoreAllMocks();
});

const show = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>
  );

describe("dashboard in two columns", () => {
  const item = (i: string, x: number, y: number, w: number, h: number): LayoutItem => ({ i, x, y, w, h });
  const at = (l: LayoutItem[]) => l.map((r) => [r.i, r.x, r.y, r.w, r.h]);

  it("puts tiles two per row in reading order, and wide ones alone", () => {
    const wide = [item("chart", 0, 2, 8, 4), item("b", 3, 0, 3, 2), item("a", 0, 0, 3, 2), item("d", 9, 0, 3, 2), item("c", 6, 0, 3, 2), item("list", 8, 2, 4, 4), item("today", 0, 6, 6, 3)];
    expect(at(twoColumnLayout(wide))).toEqual([
      ["a", 0, 0, 6, 2], ["b", 6, 0, 6, 2],
      ["c", 0, 2, 6, 2], ["d", 6, 2, 6, 2],
      ["chart", 0, 4, 12, 4],
      ["list", 0, 8, 6, 4], ["today", 6, 8, 6, 4],
    ]);
  });

  it("leaves no hole beside a tile without a neighbour of its kind", () => {
    const wide = [item("a", 0, 0, 3, 2), item("list", 0, 2, 4, 4)];
    expect(at(twoColumnLayout(wide))).toEqual([["a", 0, 0, 12, 2], ["list", 0, 2, 12, 4]]);
  });

  it("does not change the saved layout", () => {
    const wide = [item("a", 0, 0, 3, 2), item("b", 3, 0, 3, 3)];
    const before = JSON.stringify(wide);
    twoColumnLayout(wide);
    expect(JSON.stringify(wide)).toBe(before);
  });
});

describe("tables", () => {
  it("Expenses: one line per row; in a narrow window the category is its code, with the name for screen readers", async () => {
    width = 812;
    show(<ExpensesPage />);
    const row = (await screen.findByText("ACME")).closest("tr")!;
    expect(row.closest("table")).toHaveClass("whitespace-nowrap");
    expect(await within(row).findByText("Rent")).toHaveClass("sr-only");
  });

  it("Expenses: a wide window keeps the category name, in the app's language", async () => {
    width = 1200;
    show(<ExpensesPage />);
    const row = (await screen.findByText("ACME")).closest("tr")!;
    expect(await within(row).findByText("Rent")).not.toHaveClass("sr-only");
  });

  it("Machines: the location only shows in a wide window", async () => {
    width = 812;
    show(<MachinesTab />);
    const table = (await screen.findByText("Printer")).closest("table")!;
    expect(table).toHaveClass("whitespace-nowrap");
    expect(screen.queryByText("Back room")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: t.upkeep_location })).toBeNull();
    cleanup();
    width = 1200;
    show(<MachinesTab />);
    expect(await screen.findByText("Back room")).toBeInTheDocument();
  });

  it("Time Entries: one line per row", async () => {
    show(<TimeEntriesManager />);
    expect((await screen.findByRole("columnheader", { name: t.duration })).closest("table")).toHaveClass("whitespace-nowrap");
  });
});

describe("side peek width", () => {
  it("never goes under its minimum, and leaves room for the list", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 1000, right: 1000, left: 0, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
    render(<SidePeek resizable onClose={vi.fn()} onOpenFull={vi.fn()}><h2>Project</h2></SidePeek>);
    const divider = screen.getByRole("separator");
    fireEvent.keyDown(divider, { key: "Home" });
    expect(divider).toHaveAttribute("aria-valuenow", "42"); // 420px of 1000
    fireEvent.keyDown(divider, { key: "End" });
    expect(divider).toHaveAttribute("aria-valuenow", "66"); // 345px left: the list and the divider
    const panel = screen.getByRole("region", { name: t.side_peek });
    expect(panel.style.minWidth).toContain("420px");
  });
});
