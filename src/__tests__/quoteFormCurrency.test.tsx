import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QuoteFormPage } from "../pages/QuoteFormPage";
import { QuotesPage } from "../pages/QuotesPage";
import { InvoiceFormPage } from "../pages/InvoiceFormPage";
import { Sidebar } from "../components/layout/Sidebar";
import { ConfirmHost } from "../components/ui/ConfirmDialog";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { uiLabels } from "../i18n/ui";
import { getDb } from "../db";
import { setSelectHandler, executedStatements, clearExecutedStatements } from "../__mocks__/tauri-sql";
import { pickOption } from "./fixtures/dropdown";

vi.mock("../db/hooks/useNotifications", async (orig) => ({ ...(await orig<object>()), useUnreadNotificationCount: () => ({ data: 0 }) }));
vi.mock("../db/hooks/useUpkeep", async (orig) => ({ ...(await orig<object>()), useUpkeepOverview: () => ({ overdueCount: 0 }) }));
vi.mock("../db/hooks/useNeedsYou", async (orig) => ({ ...(await orig<object>()), useNeedsYouCount: () => 0 }));
vi.mock("../db/hooks/usePaperlessInbox", async (orig) => ({ ...(await orig<object>()), usePaperlessInbox: () => ({ items: [] }) }));
vi.mock("../lib/exchangeRate", async (orig) => ({
  ...(await orig<typeof import("../lib/exchangeRate")>()),
  getExchangeRate: async () => 1.25,
}));

// 3-19: a quote has a currency and Save & Preview, like an invoice.
// I-01: leaving a quote with typed text through the sidebar asks first.

const t = uiLabels.EN;
const YEAR = new Date().getFullYear();
const quote = {
  id: 9, reference: "D-1", client_id: "c1", project_id: null, billing_address_id: null, template_id: null,
  status: "sent", language: "EN", activity: "Design", activity_id: null, assignment: "", quote_date: `${YEAR}-02-01`,
  valid_until: `${YEAR}-03-01`, subtotal: 500, discount_applied: 0, discount_rate: 0, total: 500, currency: "EUR",
  converted_to_invoice_id: null, converted_to_project_id: null, notes: "",
};
const item = { id: 1, quote_id: 9, designation: "Poster design", rate: 100, unit: "h", quantity: 5, amount: 500, sort_order: 0 };

function renderAt(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Sidebar />
        <Routes>
          <Route path="/quotes" element={<QuotesPage />} />
          <Route path="/quotes/new" element={<QuoteFormPage />} />
          <Route path="/quotes/:id/edit" element={<QuoteFormPage />} />
          <Route path="/quotes/:id/preview" element={<div data-testid="preview" />} />
          <Route path="/invoices/new" element={<InvoiceFormPage />} />
          <Route path="/clients" element={<div data-testid="clients" />} />
        </Routes>
        <ConfirmHost />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await getDb();
  useOrgStore.setState({ activeId: "t1" });
  useAppStore.setState({ language: "EN", sidebarCollapsed: false });
  setSelectHandler((sql) => {
    const flat = sql.replace(/\s+/g, " ");
    if (flat.includes("FROM quote_line_items")) return [item];
    if (flat.includes("FROM quotes")) return [quote];
    if (flat.includes("FROM clients")) return [{ id: "c1", name: "ACME", language: "EN", has_discount: 0, discount_rate: 0 }];
    if (flat.includes("FROM business_profile")) return [{ id: 1, default_payment_terms_days: 30 }];
    return [];
  });
  clearExecutedStatements();
});
afterEach(() => { setSelectHandler(null); cleanup(); });

const currency = () => screen.getByRole("combobox", { name: t.currency });
const settle = () => new Promise((r) => setTimeout(r, 20));

describe("quote currency", () => {
  it("the form shows the stored currency and saves a new one", async () => {
    renderAt("/quotes/9/edit");
    await screen.findByDisplayValue("Poster design");
    expect(currency()).toHaveTextContent("EUR");
    pickOption(currency(), "USD");
    fireEvent.click(screen.getByRole("button", { name: t.update_quote }));
    await waitFor(() => expect(executedStatements.some((s) => s.sql.includes("UPDATE quotes"))).toBe(true));
    const upd = executedStatements.find((s) => s.sql.includes("UPDATE quotes"))!;
    expect(upd.sql).toContain("currency =");
    expect(upd.params).toContain("USD");
  });

  it("the list shows the amount in the quote's currency", async () => {
    renderAt("/quotes");
    expect(await screen.findByText(/EUR\s500\.00/)).toBeInTheDocument();
  });

  it("an invoice made from the quote takes its currency", async () => {
    renderAt("/invoices/new?from_quote=9");
    await screen.findByDisplayValue("Poster design");
    await waitFor(() => expect(currency()).toHaveTextContent("EUR"));
    // 500 EUR at 1.25 EUR per CHF.
    expect(await screen.findByDisplayValue("400")).toBeInTheDocument();
  });
});

describe("quote Save & Preview", () => {
  it("is on the new form, in CHF by default", async () => {
    renderAt("/quotes/new");
    expect(await screen.findByRole("button", { name: t.save_and_preview })).toBeInTheDocument();
    expect(currency()).toHaveTextContent("CHF");
  });

  it("saves, then shows the preview", async () => {
    renderAt("/quotes/9/edit");
    await screen.findByDisplayValue("Poster design");
    fireEvent.click(screen.getByRole("button", { name: t.save_and_preview }));
    expect(await screen.findByTestId("preview")).toBeInTheDocument();
    expect(executedStatements.some((s) => s.sql.includes("UPDATE quotes"))).toBe(true);
  });
});

describe("leaving a quote form through the sidebar", () => {
  it.each(["/quotes/new", "/quotes/9/edit"])("asks first once something is typed (%s)", async (at) => {
    renderAt(at);
    const field = await screen.findByPlaceholderText(t.description_work);
    if (at.includes("9")) await screen.findByDisplayValue("Poster design");
    await settle();
    fireEvent.change(field, { target: { value: "Affiche" } });
    fireEvent.click(screen.getByRole("link", { name: "Clients" }));
    const stay = await screen.findByRole("button", { name: t.stay });
    expect(screen.queryByTestId("clients")).toBeNull();
    fireEvent.click(stay);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByDisplayValue("Affiche")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Clients" }));
    fireEvent.click(await screen.findByRole("button", { name: t.leave }));
    expect(await screen.findByTestId("clients")).toBeInTheDocument();
  });

  it("doesn't ask when nothing was typed", async () => {
    renderAt("/quotes/new");
    await screen.findByPlaceholderText(t.description_work);
    await settle();
    fireEvent.click(screen.getByRole("link", { name: "Clients" }));
    expect(await screen.findByTestId("clients")).toBeInTheDocument();
  });
});
