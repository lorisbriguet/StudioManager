import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ExpensesPage } from "../pages/ExpensesPage";
import { useAppStore } from "../stores/app-store";
import { uiLabels } from "../i18n/ui";
import { getDb } from "../db";
import { setSelectHandler, executedStatements, clearExecutedStatements } from "../__mocks__/tauri-sql";
import { pickOption } from "./fixtures/dropdown";

vi.mock("../lib/pdfExtract", () => ({ extractPdfText: vi.fn(), extractImageText: vi.fn() }));

const { getExchangeRate } = vi.hoisted(() => ({
  getExchangeRate: vi.fn(async (_c: string, _d?: string | null): Promise<number | null> => 1.25),
}));
vi.mock("../lib/exchangeRate", async (orig) => ({
  ...(await orig<typeof import("../lib/exchangeRate")>()),
  getExchangeRate: (c: string, d?: string | null) => getExchangeRate(c, d),
}));

// 3-9: a saved expense opens in the same form as a new one.

const t = uiLabels.EN;
const YEAR = new Date().getFullYear();
const base = {
  category_code: "FA", due_date: `${YEAR}-02-10`, paid_date: `${YEAR}-01-12`, receipt_path: "/r/a.pdf",
  notes: "kept", created_at: "", updated_at: "",
};
const chf = { ...base, id: 1, reference: "EXP-0001", supplier: "ACME", invoice_date: `${YEAR}-01-10`, amount: 42, currency: "CHF", exchange_rate: 1, original_amount: null };
const eur = { ...base, id: 2, reference: "EXP-0002", supplier: "Hotel", invoice_date: `${YEAR}-01-11`, amount: 100, currency: "EUR", exchange_rate: 1.1, original_amount: 110 };

const updates = () => executedStatements.filter((s) => s.sql.includes("UPDATE expenses"));
/** The columns the last UPDATE set, by name. */
const written = () => {
  const { sql, params } = updates()[updates().length - 1];
  const cols = [...sql.matchAll(/(\w+) = \$(\d+)/g)].filter((m) => m[1] !== "id");
  return Object.fromEntries(cols.map((m) => [m[1], params![Number(m[2]) - 1]]));
};

async function openEdit(supplier: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ExpensesPage />
    </QueryClientProvider>
  );
  fireEvent.contextMenu((await screen.findByText(supplier)).closest("tr")!);
  fireEvent.click(await screen.findByRole("menuitem", { name: t.edit }));
  return screen.findByRole("dialog", { name: t.edit_expense });
}

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
  getExchangeRate.mockClear();
  setSelectHandler((sql) => {
    const flat = sql.replace(/\s+/g, " ");
    if (flat.includes("LOWER(supplier)")) return [chf];
    if (flat.includes("GROUP BY supplier")) return [];
    if (flat.includes("FROM expenses")) return [chf, eur];
    if (flat.includes("FROM expense_categories")) {
      return ["FA", "LO"].map((code) => ({ code, name_fr: code, name_en: code, pl_section: "operating", color: null }));
    }
    return [];
  });
  clearExecutedStatements();
});
afterEach(() => { setSelectHandler(null); cleanup(); });

describe("editing an expense", () => {
  it("opens filled in and saves only what the form holds", async () => {
    const dialog = await openEdit("ACME");
    expect(within(dialog).getByDisplayValue("ACME")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByDisplayValue("42"), { target: { value: "50" } });
    pickOption(within(dialog).getByRole("combobox", { name: t.category }), /LO/);
    fireEvent.click(within(dialog).getByRole("button", { name: t.save }));
    await waitFor(() => expect(updates()).toHaveLength(1));
    expect(written()).toEqual({
      supplier: "ACME", category_code: "LO", invoice_date: `${YEAR}-01-10`,
      amount: 50, currency: "CHF", exchange_rate: 1, original_amount: null,
    });
    expect(executedStatements.some((s) => s.sql.includes("INSERT INTO expenses"))).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a foreign expense shows its own amount and keeps its stored rate", async () => {
    const dialog = await openEdit("Hotel");
    expect(within(dialog).getByDisplayValue("110")).toBeInTheDocument();
    expect(within(dialog).getByDisplayValue("1.1")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByDisplayValue("Hotel"), { target: { value: "Hotel Sud" } });
    fireEvent.click(within(dialog).getByRole("button", { name: t.save }));
    await waitFor(() => expect(updates()).toHaveLength(1));
    expect(written()).toMatchObject({ supplier: "Hotel Sud", amount: 100, currency: "EUR", exchange_rate: 1.1, original_amount: 110 });
    expect(getExchangeRate).not.toHaveBeenCalled();
  });

  it("another currency fetches its rate; the first one again brings the stored rate back", async () => {
    const dialog = await openEdit("Hotel");
    const currency = within(dialog).getByRole("combobox", { name: t.currency });
    pickOption(currency, "USD");
    await within(dialog).findByDisplayValue("1.25");
    pickOption(currency, "EUR");
    expect(within(dialog).getByDisplayValue("1.1")).toBeInTheDocument();
  });

  it("doesn't call the expense a duplicate of itself", async () => {
    const dialog = await openEdit("ACME");
    fireEvent.blur(within(dialog).getByDisplayValue("42"));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(`${t.possible_duplicate}:`)).toBeNull();
  });

  it("a click on the row opens the form, not the menu", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ExpensesPage />
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByText("ACME"));
    expect(await screen.findByRole("dialog", { name: t.edit_expense })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
