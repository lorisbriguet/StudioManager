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

import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { freshRealDb, rawDb } from "./fixtures/realSqlite";
import { getDashboardKPIs } from "../db/queries/finance";
import { VatThresholdCallout } from "../components/dashboard/VatThresholdCallout";
import { useAppStore } from "../stores/app-store";

// 2-D22: other income (a grant) counted as turnover in the VAT warning.

const YEAR = new Date().getFullYear();
const invoice = (total: number, status = "sent") =>
  rawDb().prepare("INSERT INTO invoices (reference, client_id, status, invoice_date, subtotal, total, chf_equivalent) VALUES (?, 'c1', ?, ?, ?, ?, ?)")
    .run(`${YEAR}-${total}-${status}`, status, `${YEAR}-01-02`, total, total, total);

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><VatThresholdCallout /></QueryClientProvider>);
  return qc;
}

beforeEach(async () => {
  useAppStore.setState({ language: "EN" });
  await freshRealDb();
  rawDb().exec("INSERT INTO clients (id, name) VALUES ('c1', 'Atelier A'); INSERT OR IGNORE INTO business_profile (id) VALUES (1); UPDATE business_profile SET vat_exempt = 1;");
  rawDb().prepare("INSERT INTO income (reference, date, amount) VALUES ('R-1', ?, 45000)").run(`${YEAR}-01-03`);
});
afterEach(() => vi.useRealTimers());

describe("VAT threshold warning", () => {
  it("counts invoices only: a grant doesn't bring it closer", async () => {
    invoice(50_000);
    invoice(40_000, "draft");
    expect(await getDashboardKPIs(YEAR)).toMatchObject({ total_invoiced: 95_000, invoice_revenue: 50_000 });
    const qc = show();
    await vi.waitFor(() => expect(qc.getQueryCache().getAll().every((q) => q.state.status === "success")).toBe(true));
    expect(screen.queryByText(/VAT threshold/)).toBeNull();
  });

  it("shows the invoiced amount once it reaches 80%", async () => {
    invoice(84_000);
    show();
    expect(await screen.findByText(/84.000\.00, 84% of the/)).toBeInTheDocument();
  });
});
