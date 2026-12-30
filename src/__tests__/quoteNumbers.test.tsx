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

import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { freshRealDb, rawDb } from "./fixtures/realSqlite";
import { useDeleteQuote, useUpdateQuote } from "../db/hooks/useQuotes";
import { deleteClient } from "../db/queries/clients";
import { getNextQuoteReference } from "../db/queries/quotes";
import { useUndoStore } from "../stores/undo-store";
import { useAppStore } from "../stores/app-store";

// 2-D20: deleting the last sent quote freed its number for the next one.

function hook<T>(fn: () => T): T {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(fn, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> }).result.current;
}
const refs = () => rawDb().prepare("SELECT id, reference FROM quotes ORDER BY reference").all().map((r) => r.reference);
const draft = (id: number, date = "2026-03-01", client = "c1") =>
  rawDb().prepare("INSERT INTO quotes (id, reference, client_id, status, quote_date, total) VALUES (?, ?, ?, 'draft', ?, 10)").run(id, `DRAFT-${id}`, client, date);
const send = (id: number) => hook(() => useUpdateQuote()).mutateAsync({ id, data: { status: "sent" } });
const refOf = (id: number) => rawDb().prepare("SELECT reference FROM quotes WHERE id = ?").get(id)?.reference;

beforeEach(async () => {
  useAppStore.setState({ language: "EN" });
  useUndoStore.setState({ stack: [], redoStack: [] });
  await freshRealDb();
  rawDb().exec("INSERT INTO clients (id, name) VALUES ('c1', 'Atelier A'), ('c2', 'Atelier B')");
});
afterEach(() => vi.useRealTimers());

describe("quote numbers", () => {
  it("are never given twice, and undoing the delete brings the quote back", async () => {
    draft(1); draft(2); draft(3);
    await send(1);
    await send(2);
    await hook(() => useDeleteQuote()).mutateAsync(2);
    const undoDelete = useUndoStore.getState().stack[0];
    await send(3);
    expect(refOf(3)).toBe("D-2026-003");
    await undoDelete.execute();
    expect(refs()).toEqual(["D-2026-001", "D-2026-002", "D-2026-003"]);
  });

  it("stay used when the whole client is deleted", async () => {
    draft(1, "2026-03-01", "c2");
    await send(1);
    await deleteClient("c2");
    expect(await getNextQuoteReference(2026)).toBe("D-2026-002");
  });

  it("start at 001 in each new year", async () => {
    draft(1); draft(2, "2027-01-04");
    await send(1);
    await send(2);
    expect(refs()).toEqual(["D-2026-001", "D-2027-001"]);
  });

  it("a new quote still gets its own line items (the counter doesn't change the inserted id)", async () => {
    const { createQuoteWithLineItems } = await import("../db/queries/quotes");
    const id = await createQuoteWithLineItems(
      { reference: "D-2026-009", client_id: "c1", status: "sent", quote_date: "2026-03-01", total: 5 } as never,
      [{ designation: "Logo", rate: 5, unit: "h", quantity: 1, amount: 5, sort_order: 0 }] as never
    );
    expect(refOf(id)).toBe("D-2026-009");
    expect(rawDb().prepare("SELECT COUNT(*) AS n FROM quote_line_items WHERE quote_id = ?").get(id)?.n).toBe(1);
    expect(await getNextQuoteReference(2026)).toBe("D-2026-010");
  });

  it("loading demo data twice starts the counters from its own quotes", async () => {
    const { getDb } = await import("../db");
    const { seedPersona } = await import("../db/seeds/personas");
    for (const persona of ["designer", "music", "designer"] as const) await seedPersona(await getDb(), persona, { withConfig: true });
    const max = rawDb().prepare(
      `SELECT substr(reference, 1, 7) AS prefix, MAX(CAST(substr(reference, 8) AS INTEGER)) AS last_number
       FROM quotes WHERE reference LIKE 'D-%' GROUP BY 1 ORDER BY 1`
    ).all();
    expect(max.length).toBeGreaterThan(0);
    expect(rawDb().prepare("SELECT prefix, last_number FROM reference_numbers ORDER BY prefix").all()).toEqual(max);
  });
});
