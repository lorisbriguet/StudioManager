import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { InvoiceFormPage } from "../pages/InvoiceFormPage";
import { useAppStore } from "../stores/app-store";
import { getDb } from "../db";
import { setSelectHandler } from "../__mocks__/tauri-sql";
import { clientFixture, profileFixture, templateFixture } from "./fixtures/pdfFixtures";

// What the invoice form says before a problem reaches the PDF: an invoice that
// is already issued, a sender with no name, address or IBAN, and a billing name
// the QR-bill has no room for.

const LONG_NAME = "Association pour la promotion des arts graphiques et de la typographie en Suisse romande";

interface Setup {
  invoice?: Record<string, unknown>;
  client?: Record<string, unknown>;
  profile?: Record<string, unknown>;
  template?: Record<string, unknown>;
}

function renderForm({ invoice = {}, client = {}, profile = {}, template = {} }: Setup = {}) {
  const row = {
    id: 7, reference: "2026-0007", client_id: "c1", project_id: null, contact_id: null,
    billing_address_id: null, template_id: 1, status: "sent", language: "EN",
    activity: "Design", activity_id: null, assignment: "", invoice_date: "2026-02-01",
    due_date: "2026-03-01", payment_terms_days: 30, subtotal: 500, discount_applied: 0,
    discount_rate: 0, discount_label: "", total: 500, po_number: null, paid_date: null,
    pdf_path: null, from_quote_id: null, notes: "", currency: "CHF", exchange_rate: 1,
    chf_equivalent: 500, reminder_count: 0, last_reminder_date: null, ...invoice,
  };
  setSelectHandler((sql) => {
    const flat = sql.replace(/\s+/g, " ");
    if (flat.includes("FROM invoice_line_items")) {
      return [{ id: 1, invoice_id: 7, designation: "Poster design", rate: 100, unit: "h", quantity: 5, amount: 500, sort_order: 0 }];
    }
    if (flat.includes("FROM invoice_templates")) return [{ ...templateFixture, ...template }];
    if (flat.includes("FROM invoices")) return [row];
    if (flat.includes("FROM clients")) return [{ ...clientFixture, id: "c1", ...client }];
    if (flat.includes("FROM business_profile")) return [{ ...profileFixture, ...profile }];
    return [];
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/invoices/7/edit"]}>
        <Routes>
          <Route path="/invoices/:id/edit" element={<InvoiceFormPage />} />
          <Route path="/profile" element={<div data-testid="profile-probe" />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const loaded = () => screen.findByDisplayValue("Poster design");
const DRAFT = { reference: "DRAFT-7", status: "draft" };

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
});

afterEach(() => {
  setSelectHandler(null);
  cleanup();
});

describe("editing an issued invoice", () => {
  it("says it is already issued", async () => {
    renderForm();
    expect(await screen.findByText(/already issued/i)).toBeInTheDocument();
  });

  it("says nothing on a draft", async () => {
    renderForm({ invoice: DRAFT });
    await loaded();
    expect(screen.queryByText(/already issued/i)).toBeNull();
  });
});

describe("missing sender details", () => {
  it("names what is missing and opens the business profile", async () => {
    renderForm({ invoice: DRAFT, profile: { owner_name: "", address: "", postal_code: "", city: "", iban: "" } });
    expect(await screen.findByText(/business profile is incomplete: name, address, IBAN/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Business Profile" }));
    await waitFor(() => expect(screen.getByTestId("profile-probe")).toBeInTheDocument());
  });

  it("names only the IBAN when the rest is there", async () => {
    renderForm({ invoice: DRAFT, profile: { iban: " " } });
    expect(await screen.findByText(/business profile is incomplete: IBAN/i)).toBeInTheDocument();
  });

  it("says nothing when the profile is complete", async () => {
    renderForm({ invoice: DRAFT });
    await loaded();
    expect(screen.queryByText(/incomplete/i)).toBeNull();
  });
});

describe("a payer the QR-bill has no room for", () => {
  const warning = /QR-bill leaves the payer empty/i;

  it("warns on a billing name over 70 characters", async () => {
    renderForm({ invoice: DRAFT, client: { billing_name: LONG_NAME } });
    expect(await screen.findByText(warning)).toHaveTextContent("70");
  });

  it("warns on a city over 35 characters", async () => {
    renderForm({ invoice: DRAFT, client: { postal_city: "1000 Saint-Barthelemy-sur-la-Colline-du-Haut-Lac" } });
    expect(await screen.findByText(warning)).toHaveTextContent("35");
  });

  it.each([
    ["the name fits", {}],
    ["the invoice is in euros", { invoice: { ...DRAFT, currency: "EUR" }, client: { billing_name: LONG_NAME } }],
    ["the template hides the QR-bill", { client: { billing_name: LONG_NAME }, template: { show_qr_bill: 0 } }],
  ] as [string, Setup][])("says nothing when %s", async (_name, setup) => {
    renderForm({ invoice: DRAFT, ...setup });
    await loaded();
    expect(screen.queryByText(warning)).toBeNull();
  });
});
