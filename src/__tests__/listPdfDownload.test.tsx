import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { getDb } from "../db";
import { setSelectHandler } from "../__mocks__/tauri-sql";
import { useAppStore } from "../stores/app-store";

const { save, writeFile, built } = vi.hoisted(() => ({
  save: vi.fn(),
  writeFile: vi.fn(async () => {}),
  built: async () => ({ bytes: new Uint8Array([1]), fileStem: "2026-001_ACME", client: {}, reference: "2026-001" }),
}));
// The dialog and fs plugins are one module here (vitest.config.ts aliases both).
vi.mock("@tauri-apps/plugin-fs", async (orig) => ({ ...(await orig<object>()), save, writeFile }));
vi.mock("../lib/documentPdf", () => ({ buildQuotePdf: built, exportInvoicePdf: built }));
vi.mock("../lib/invoicePdfStore", () => ({ generateAndStoreInvoicePdf: vi.fn(async () => {}) }));
vi.mock("../lib/notify", async (orig) => ({
  ...(await orig<typeof import("../lib/notify")>()),
  ...(await import("../__mocks__/notify")).notifyMockModule(),
}));

import { notify } from "../lib/notify";
import { InvoicesPage } from "../pages/InvoicesPage";
import { QuotesPage } from "../pages/QuotesPage";

const YEAR = new Date().getFullYear();
const row = {
  id: 1, reference: "2026-001", status: "sent", client_id: "c1", project_id: null,
  invoice_date: `${YEAR}-02-01`, quote_date: `${YEAR}-02-01`, due_date: `${YEAR}-12-31`,
  total: 100, currency: "CHF", chf_equivalent: 100, reminder_count: 0, pdf_path: null, notes: "",
};

async function download(page: ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>
  );
  fireEvent.contextMenu((await screen.findByText("2026-001")).closest("tr")!);
  fireEvent.click(await screen.findByText("Download PDF"));
}

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
  save.mockReset();
  writeFile.mockClear();
  vi.mocked(notify.success).mockClear();
  setSelectHandler((sql) => {
    if (/FROM (invoices|quotes)\b/.test(sql)) return [row];
    if (sql.includes("FROM clients")) return [{ id: "c1", name: "ACME" }];
    return [];
  });
});

afterEach(() => {
  cleanup();
  setSelectHandler(null);
});

describe.each([
  ["invoices", <InvoicesPage key="i" />],
  ["quotes", <QuotesPage key="q" />],
])("Download PDF from the %s list", (_name, page) => {
  it("asks where to save and writes there", async () => {
    save.mockResolvedValue("/picked/x.pdf");
    await download(page);
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith("PDF saved"));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "2026-001_ACME.pdf" }));
    expect(writeFile).toHaveBeenCalledWith("/picked/x.pdf", new Uint8Array([1]));
  });

  it("says nothing when the dialog is cancelled", async () => {
    save.mockResolvedValue(null);
    await download(page);
    await waitFor(() => expect(save).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(writeFile).not.toHaveBeenCalled();
    expect(notify.success).not.toHaveBeenCalled();
  });
});
