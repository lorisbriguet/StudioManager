import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("@tauri-apps/plugin-sql", async () => ({ default: (await import("./fixtures/realSqlite")).RealDatabase }));
vi.mock("@tauri-apps/api/core", async (orig) => ({
  ...(await orig<object>()),
  invoke: (await import("./fixtures/realSqlite")).realInvoke,
}));
vi.mock("../db/seeds/user-guide", () => ({ seedUserGuide: async () => {} }));
vi.mock("../lib/log", () => ({ logError: vi.fn(async () => {}), logWarn: vi.fn(async () => {}), logInfo: vi.fn(async () => {}), logDebug: vi.fn(async () => {}) }));
vi.mock("../lib/invoicePdfStore", () => ({ generateAndStoreInvoicePdf: vi.fn(async () => {}) }));
vi.mock("../lib/notify", async (orig) => ({
  ...(await orig<typeof import("../lib/notify")>()),
  ...(await import("../__mocks__/notify")).notifyMockModule(),
}));

import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { ReactNode } from "react";
vi.mock("@react-pdf/renderer", () => ({
  PDFViewer: () => null,
  pdf: () => ({ toBlob: async () => new Blob([new Uint8Array([1])], { type: "application/pdf" }) }),
}));
vi.mock("../lib/pdfPostProcess", () => ({ postProcessInvoicePdf: async (b: Uint8Array) => b }));
vi.mock("../components/invoice/InvoicePDF", () => ({ InvoicePDF: () => null }));
vi.mock("../lib/saveFileAs", () => ({ saveFileAs: vi.fn(async () => true) }));
vi.mock("../lib/documentPdf", async (orig) => ({ ...(await orig<object>()), exportInvoicePdf: vi.fn(async () => ({ fileStem: "x", bytes: new Uint8Array([1]), reference: "x", client: {} })) }));
vi.mock("../components/quote/QuotePDF", () => ({ QuotePDF: () => null }));
vi.mock("../lib/exchangeRate", async (orig) => ({ ...(await orig<object>()), getExchangeRate: vi.fn(async () => 0.8) }));
import { pickOption } from "./fixtures/dropdown";
import { freshRealDb, rawDb } from "./fixtures/realSqlite";
import { InvoicesPage } from "../pages/InvoicesPage";
import { InvoicePreviewPage } from "../pages/InvoicePreviewPage";
import { ConfirmHost } from "../components/ui";
import { useAppStore } from "../stores/app-store";
import { useConfirmStore } from "../stores/confirm-store";
import { saveFileAs } from "../lib/saveFileAs";
import { notify } from "../lib/notify";
import { getExchangeRate } from "../lib/exchangeRate";

// 2-D17: a draft sent weeks after its date went out already past due, and a
// December draft sent in January took a number of the closed year.
// 2-D18: the list's year total counted drafts.

const row = (id: number) =>
  ({ ...rawDb().prepare("SELECT reference, status, invoice_date, due_date, exchange_rate, chf_equivalent FROM invoices WHERE id = ?").get(id) }) as Record<string, unknown>;

function insert(id: number, over: Record<string, string | number> = {}) {
  const r = {
    id, reference: `DRAFT-${id}`, client_id: "c1", status: "draft", invoice_date: "2026-12-01", due_date: "2026-12-11",
    payment_terms_days: 10, subtotal: 100, total: 100, currency: "CHF", exchange_rate: 1, chf_equivalent: 100, ...over,
  };
  const k = Object.keys(r);
  rawDb().prepare(`INSERT INTO invoices (${k.join(",")}) VALUES (${k.map(() => "?").join(",")})`).run(...Object.values(r));
}

function show(ui: ReactNode = <InvoicesPage />, path = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      <ConfirmHost />
    </QueryClientProvider>
  );
}
/** Only the running year starts open. */
const openYear = async () => {
  const year = await screen.findByText("2026");
  if (!screen.queryByRole("button", { name: "More actions" })) fireEvent.click(year);
};
const menu = async (item: string, year = true) => {
  if (year) await openYear();
  fireEvent.click((await screen.findAllByRole("button", { name: "More actions" }))[0]);
  fireEvent.click(await screen.findByText(item));
};
const answer = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const TODAY = { invoice_date: "2027-01-05", due_date: "2027-01-15", reference: "2027-001", status: "sent" };
const KEPT = { invoice_date: "2026-12-01", due_date: "2026-12-11", reference: "2026-001", status: "sent" };

beforeEach(async () => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-05T10:00:00"));
  useAppStore.setState({ language: "EN" });
  useConfirmStore.setState({ queue: [] });
  await freshRealDb();
  rawDb().exec("INSERT INTO clients (id, name) VALUES ('c1', 'Atelier A')");
});
afterEach(() => vi.useRealTimers());

describe("sending a draft dated before today", () => {
  it("dated today: new due date from the terms, number of the new year", async () => {
    insert(1);
    show();
    await menu("Mark as sent");
    await answer("Date it today");
    await waitFor(() => expect(row(1)).toMatchObject(TODAY));
  });

  it("keeping the date sends it as it is", async () => {
    insert(1);
    show();
    await menu("Mark as sent");
    await answer("Keep the date");
    await waitFor(() => expect(row(1)).toMatchObject(KEPT));
  });

  it("Cancel sends nothing", async () => {
    insert(1);
    show();
    await menu("Mark as sent");
    await answer("Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(row(1)).toMatchObject({ status: "draft", reference: "DRAFT-1", invoice_date: "2026-12-01" });
  });

  it("asks nothing for a draft dated today or later", async () => {
    insert(1, { invoice_date: "2027-01-05", due_date: "2027-01-30" });
    show();
    await menu("Mark as sent", false);
    await waitFor(() => expect(row(1)).toMatchObject({ status: "sent", due_date: "2027-01-30" }));
    expect(screen.queryByText("Date it today?")).toBeNull();
  });

  it("asks from the status menu of the row", async () => {
    insert(1);
    show();
    await openYear();
    pickOption(await screen.findByRole("combobox", { name: /Status: Draft/ }), "Sent");
    await answer("Date it today");
    await waitFor(() => expect(row(1)).toMatchObject(TODAY));
  });

  it("marking it paid doesn't ask: it isn't being sent", async () => {
    insert(1);
    show();
    await menu("Mark as paid");
    await waitFor(() => expect(row(1)).toMatchObject({ ...KEPT, status: "paid" }));
  });

  it("asks when a download marks it sent, and Cancel there exports nothing", async () => {
    insert(1);
    show();
    await menu("Download PDF");
    await answer("Mark as sent & export");
    await screen.findByText("Date it today?");
    await answer("Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(row(1).status).toBe("draft");
    expect(saveFileAs).not.toHaveBeenCalled();
    await menu("Download PDF");
    await answer("Mark as sent & export");
    await answer("Date it today");
    await waitFor(() => expect(saveFileAs).toHaveBeenCalled());
    expect(row(1)).toMatchObject(TODAY);
  });

  it("asks on the preview page", async () => {
    insert(1);
    show(<Routes><Route path="/invoices/:id" element={<InvoicePreviewPage />} /></Routes>, "/invoices/1");
    await answer("Download PDF");
    await answer("Mark as sent & export");
    await answer("Date it today");
    await waitFor(() => expect(saveFileAs).toHaveBeenCalled());
    expect(row(1)).toMatchObject(TODAY);
  });

  it("asks once for a selection, and only re-dates the old ones", async () => {
    insert(1);
    insert(2, { invoice_date: "2026-12-20", due_date: "2026-12-30" });
    insert(3, { invoice_date: "2027-01-08", due_date: "2027-02-01" });
    show();
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select all" }));
    await answer("Mark as sent");
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Drafts dated before today: 2/)).toBeInTheDocument();
    await answer("Date them today");
    await waitFor(() => expect([1, 2, 3].map((i) => row(i).status)).toEqual(["sent", "sent", "sent"]));
    expect(useConfirmStore.getState().queue).toHaveLength(0);
    expect([1, 2, 3].map((i) => row(i).invoice_date)).toEqual(["2027-01-05", "2027-01-05", "2027-01-08"]);
    expect([1, 2, 3].map((i) => row(i).due_date)).toEqual(["2027-01-15", "2027-01-15", "2027-02-01"]);
    expect([1, 2, 3].map((i) => row(i).reference).sort()).toEqual(["2027-001", "2027-002", "2027-003"]);
  });

  it("takes the new day's rate for another currency, as the form does", async () => {
    insert(1, { currency: "EUR", exchange_rate: 1, chf_equivalent: 100 });
    show();
    await menu("Mark as sent");
    await answer("Date it today");
    await waitFor(() => expect(row(1)).toMatchObject({ ...TODAY, exchange_rate: 0.8, chf_equivalent: 125 }));
    expect(getExchangeRate).toHaveBeenCalledWith("EUR", "2027-01-05");
  });

  it("keeps a CHF equivalent typed by hand", async () => {
    insert(1, { currency: "EUR", exchange_rate: 1, chf_equivalent: 97 });
    show();
    await menu("Mark as sent");
    await answer("Date it today");
    await waitFor(() => expect(row(1)).toMatchObject({ ...TODAY, exchange_rate: 1, chf_equivalent: 97 }));
  });

  it("offline, keeps the stored rate and says so", async () => {
    vi.mocked(getExchangeRate).mockResolvedValue(null);
    insert(1, { currency: "EUR", exchange_rate: 1, chf_equivalent: 100 });
    show();
    await menu("Mark as sent");
    await answer("Date it today");
    await waitFor(() => expect(row(1)).toMatchObject({ ...TODAY, exchange_rate: 1, chf_equivalent: 100 }));
    expect(notify.warning).toHaveBeenCalled();
  });
});

describe("the year total of the list", () => {
  it("adds up sent, paid and overdue invoices in CHF", async () => {
    insert(1, { total: 7000, chf_equivalent: 7000 });
    insert(2, { reference: "2026-001", status: "sent", total: 100, chf_equivalent: 100 });
    insert(3, { reference: "2026-002", status: "paid", total: 200, currency: "EUR", chf_equivalent: 250 });
    // No equivalent: the P&L counts its total, not 0.
    insert(4, { reference: "2026-003", status: "overdue", total: 30, currency: "EUR", chf_equivalent: 0 });
    insert(5, { reference: "2026-004", status: "cancelled", total: 900, chf_equivalent: 900 });
    show();
    const group = (await screen.findByText("5 invoices")).closest("tr")!;
    expect(group).toHaveTextContent(/CHF\s?380\.00/);
  });
});
