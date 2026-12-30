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

import { QueryClient } from "@tanstack/react-query";
import { freshRealDb, rawDb } from "./fixtures/realSqlite";
import { getDueTemplates } from "../db/queries/recurring";
import { setClientArchived } from "../db/queries/clients";
import { runRecurringCheck } from "../hooks/useRecurringCheck";
import { useAppStore } from "../stores/app-store";

// 2-D12: an archived client's recurring invoices kept creating drafts.

const nextDue = (id = 1) =>
  rawDb().prepare("SELECT next_due FROM recurring_invoice_templates WHERE id = ?").get(id)?.next_due;
const drafts = () =>
  rawDb().prepare("SELECT invoice_date FROM invoices WHERE reference LIKE 'DRAFT-%' ORDER BY invoice_date").all().map((r) => r.invoice_date);

function at(day: string) {
  vi.setSystemTime(new Date(`${day}T10:00:00`));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("2026-02-10");
  useAppStore.setState({ language: "EN" });
  await freshRealDb();
  rawDb().exec(`
    INSERT INTO clients (id, name) VALUES ('c1', 'Atelier A'), ('c2', 'Atelier B');
    INSERT INTO invoices (id, reference, client_id, status, invoice_date, subtotal, total, chf_equivalent)
      VALUES (1, '2026-001', 'c1', 'sent', '2026-01-31', 100, 100, 100), (2, '2026-002', 'c2', 'sent', '2026-01-31', 100, 100, 100);
    INSERT INTO recurring_invoice_templates (id, base_invoice_id, client_id, frequency, next_due, active)
      VALUES (1, 1, 'c1', 'monthly', '2026-02-28', 1), (2, 2, 'c2', 'monthly', '2026-12-31', 1);
  `);
});
afterEach(() => vi.useRealTimers());

describe("recurring invoices of an archived client", () => {
  it("are not due while the client is archived; other clients' are", async () => {
    await setClientArchived("c1", true);
    at("2027-01-05");
    expect((await getDueTemplates()).map((t) => t.id)).toEqual([2]);
  });

  it("start again with the next date after restoring, without the missed ones", async () => {
    await setClientArchived("c1", true);
    at("2026-06-15");
    expect(await runRecurringCheck(new QueryClient())).toBe(0);
    await setClientArchived("c1", false);
    expect(nextDue()).toBe("2026-06-30");
    expect(await runRecurringCheck(new QueryClient())).toBe(0);
    at("2026-07-01");
    expect(await runRecurringCheck(new QueryClient())).toBe(1);
    expect(drafts()).toEqual(["2026-06-30"]);
    // The day of the month still comes from the base invoice (31 January).
    expect(nextDue()).toBe("2026-07-31");
  });

  it("keep a date that falls on the day the client is restored", async () => {
    await setClientArchived("c1", true);
    at("2026-03-31");
    await setClientArchived("c1", false);
    expect(nextDue()).toBe("2026-03-31");
  });

  it("restoring leaves an unreadable date, a future date and other clients alone", async () => {
    rawDb().exec("UPDATE recurring_invoice_templates SET next_due = 'soon' WHERE id = 1");
    at("2027-03-01");
    await setClientArchived("c1", false);
    expect(nextDue(1)).toBe("soon");
    expect(nextDue(2)).toBe("2026-12-31");
  });
});
