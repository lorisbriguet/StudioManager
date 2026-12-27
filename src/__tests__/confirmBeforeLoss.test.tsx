import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { InvoicesPage } from "../pages/InvoicesPage";
import { ProfilePage } from "../pages/ProfilePage";
import { ProjectsPage } from "../pages/ProjectsPage";
import { QuotesPage } from "../pages/QuotesPage";
import { ConfirmHost } from "../components/ui/ConfirmDialog";
import { useAppStore } from "../stores/app-store";
import { getDb } from "../db";
import { setSelectHandler, executedStatements, clearExecutedStatements } from "../__mocks__/tauri-sql";

const YEAR = new Date().getFullYear();
const quote = { id: 3, reference: `O-${YEAR}-003`, client_id: "c1", project_id: null, status: "sent", quote_date: `${YEAR}-02-01`, total: 500, converted_to_invoice_id: null, converted_to_project_id: null };
const invoice = { id: 7, reference: `${YEAR}-0007`, client_id: "c1", project_id: null, status: "sent", invoice_date: `${YEAR}-02-01`, due_date: `${YEAR}-12-31`, paid_date: null, total: 500, currency: "CHF", chf_equivalent: 500, reminder_count: 0, pdf_path: null };
const template = { id: 5, name: "Letterhead", is_default: 0 };
const project = { id: 1, client_id: "c1", name: "Brochure", description: "", status: "active", start_date: null, deadline: null, notes: "", layout_config: null, folder_path: null, created_at: "", updated_at: "" };

function renderPage(page: React.ReactElement, tables: Record<string, unknown[]>) {
  setSelectHandler((sql) => {
    const flat = sql.replace(/\s+/g, " ");
    const hit = Object.keys(tables).find((table) => new RegExp(`FROM ${table}\\b`).test(flat));
    if (hit) return tables[hit];
    return /FROM clients\b/.test(flat) ? [{ id: "c1", name: "ACME" }] : [];
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{page}<ConfirmHost /></MemoryRouter>
    </QueryClientProvider>
  );
}
const ran = (sql: string) => executedStatements.some((s) => s.sql.includes(sql));
const answer = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN", projectOpenMode: "page" });
  clearExecutedStatements();
});
afterEach(() => {
  setSelectHandler(null);
  cleanup();
});

describe("questions before something is lost", () => {
  async function deleteQuote(status: string) {
    renderPage(<QuotesPage />, { quotes: [{ ...quote, status }] });
    fireEvent.contextMenu((await screen.findByText("ACME")).closest("tr")!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  }

  it("asks before deleting a sent quote", async () => {
    await deleteQuote("sent");
    expect(await screen.findByRole("dialog", { name: `Delete ${quote.reference}?` })).toHaveTextContent("The client may already have it");
    await answer("Cancel");
    expect(ran("DELETE FROM quotes")).toBe(false);
  });

  it("deletes a draft quote at once (its toast has Undo)", async () => {
    await deleteQuote("draft");
    await waitFor(() => expect(ran("DELETE FROM quotes")).toBe(true));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks before cancelling an invoice", async () => {
    renderPage(<InvoicesPage />, { invoices: [invoice] });
    const pick = async () => {
      fireEvent.click(await screen.findByRole("combobox", { name: `Status: ${invoice.reference}` }));
      fireEvent.click(await screen.findByRole("option", { name: "Cancelled" }));
    };
    await pick();
    expect(await screen.findByRole("dialog", { name: `Cancel invoice ${invoice.reference}?` })).toHaveTextContent("VOID");
    await answer("Keep invoice");
    expect(ran("UPDATE invoices")).toBe(false);
    await pick();
    await screen.findByRole("dialog");
    await answer("Cancel invoice");
    await waitFor(() => expect(ran("UPDATE invoices")).toBe(true));
  });

  it("asks before deleting an invoice template, and says what happens to its documents", async () => {
    renderPage(<ProfilePage />, { invoice_templates: [template], business_profile: [{ id: 1, owner_name: "Studio" }] });
    fireEvent.click(await screen.findByRole("button", { name: "Templates" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete template" }));
    expect(await screen.findByRole("dialog", { name: "Delete Letterhead?" })).toHaveTextContent("default template");
    await answer("Cancel");
    expect(ran("DELETE FROM invoice_templates")).toBe(false);
  });
});

describe("renaming a project", () => {
  it("from the card menu", async () => {
    renderPage(<ProjectsPage />, { projects: [project] });
    fireEvent.contextMenu((await screen.findByText("Brochure")).closest("[data-list-row]")!);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "Brochure 2027" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(executedStatements.find((s) => s.sql.includes("UPDATE projects"))?.params).toContain("Brochure 2027"));
  });

  it("from its title in the peek", async () => {
    useAppStore.setState({ projectOpenMode: "peek" });
    renderPage(<ProjectsPage />, { projects: [project] });
    fireEvent.click(await screen.findByRole("button", { name: "Brochure" }));
    const peek = await screen.findByRole("region", { name: "Side Peek" });
    await waitFor(() => expect(peek.querySelector("h2 button")).not.toBeNull());
    fireEvent.click(peek.querySelector("h2 button")!);
    const field = screen.getByRole("textbox", { name: "Rename" });
    expect(field).toHaveValue("Brochure");
    fireEvent.change(field, { target: { value: "Flyer" } });
    fireEvent.blur(field);
    await waitFor(() => expect(executedStatements.find((s) => s.sql.includes("UPDATE projects"))?.params).toContain("Flyer"));
  });
});

describe("bulk Mark as sent", () => {
  const select = async (name: string) => fireEvent.click(await screen.findByRole("checkbox", { name }));

  it("isn't offered for quotes that have left draft", async () => {
    renderPage(<QuotesPage />, { quotes: [quote] });
    await select(`Select ${quote.reference}`);
    expect(screen.getByRole("button", { name: "Export PDFs" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
  });

  it("isn't offered for invoices that have left draft", async () => {
    renderPage(<InvoicesPage />, { invoices: [{ ...invoice, status: "paid" }] });
    await select(`Select ${invoice.reference}`);
    expect(screen.getByRole("button", { name: "Export PDFs" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as sent" })).toBeNull();
  });
});
