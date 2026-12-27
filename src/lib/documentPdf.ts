import { createElement } from "react";
import { pdf } from "@react-pdf/renderer";
import { readFile } from "@tauri-apps/plugin-fs";
import { logWarn } from "./log";
import { InvoicePDF } from "../components/invoice/InvoicePDF";
import { QuotePDF } from "../components/quote/QuotePDF";
import { getInvoice, getInvoiceLineItems } from "../db/queries/invoices";
import { getQuote, getQuoteLineItems } from "../db/queries/quotes";
import { getClient, getClientContact, getClientAddresses } from "../db/queries/clients";
import { getBusinessProfile } from "../db/queries/business-profile";
import { getInvoiceTemplate } from "../db/queries/invoiceTemplates";
import { getProject } from "../db/queries/projects";
import { postProcessInvoicePdf } from "./pdfPostProcess";
import { documentPdfStem } from "./pdfFilename";
import type { Invoice } from "../types/invoice";
import type { Quote } from "../types/quote";
import type { Client } from "../types/client";

/**
 * The one place invoice and quote PDFs are rendered outside the live preview.
 * Every export (list download, email, bulk export, trustee export, stored
 * PDF) goes through these, so they all get the same props as the preview:
 * template, contact, billing address, project and, for invoices, the VOID
 * overlay on cancelled ones.
 */

export interface BuiltInvoicePdf {
  bytes: Uint8Array<ArrayBuffer>;
  invoice: Invoice;
  client: Client;
  reference: string;
  /** File name without ".pdf" (see documentPdfStem). */
  fileStem: string;
}

export interface BuiltQuotePdf {
  bytes: Uint8Array<ArrayBuffer>;
  quote: Quote;
  client: Client;
  /** Drafts collapse to "DRAFT" (used as the email subject). */
  reference: string;
  /** File name without ".pdf" (see documentPdfStem). */
  fileStem: string;
}

async function renderToBytes(doc: ReturnType<typeof createElement>): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await pdf(doc as never).toBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Returns null when the invoice, its client or the business profile is missing.
 * `withReminder: false` leaves out the reminder banner: the stored PDF and the
 * trustee's copy are the invoice as the client first got it.
 */
export async function buildInvoicePdf(
  invoiceId: number,
  { withReminder = true }: { withReminder?: boolean } = {},
): Promise<BuiltInvoicePdf | null> {
  const [invoice, lineItems, profile] = await Promise.all([
    getInvoice(invoiceId),
    getInvoiceLineItems(invoiceId),
    getBusinessProfile(),
  ]);
  if (!invoice || !profile) return null;
  const client = await getClient(invoice.client_id);
  if (!client) return null;

  const [contact, addresses, project, template] = await Promise.all([
    invoice.contact_id ? getClientContact(invoice.contact_id) : Promise.resolve(null),
    invoice.billing_address_id ? getClientAddresses(invoice.client_id) : Promise.resolve([]),
    invoice.project_id ? getProject(invoice.project_id) : Promise.resolve(null),
    invoice.template_id ? getInvoiceTemplate(invoice.template_id) : Promise.resolve(null),
  ]);
  const contactName = contact ? `${contact.first_name} ${contact.last_name}`.trim() : undefined;
  const billingAddress = addresses.find((a) => a.id === invoice.billing_address_id) ?? null;

  const raw = await renderToBytes(
    createElement(InvoicePDF, {
      invoice,
      lineItems,
      client,
      profile,
      contactName,
      billingAddress,
      projectName: project?.name,
      reminderCount: withReminder ? invoice.reminder_count : 0,
      template: template ?? undefined,
    })
  );
  const bytes = new Uint8Array(
    await postProcessInvoicePdf(raw, { isCancelled: invoice.status === "cancelled", lang: invoice.language })
  );
  return { bytes, invoice, client, reference: invoice.reference, fileStem: invoiceStem(invoice, client) };
}

const invoiceStem = (invoice: Invoice, client: Client) =>
  documentPdfStem(
    "invoice",
    { reference: invoice.reference, status: invoice.status, language: invoice.language, date: invoice.invoice_date },
    client.name,
  );

/**
 * The stored file to show or hand out for this invoice: the document as the
 * client first got it. Null for a draft (none yet) and once a reminder is
 * generated: that one is drawn live, so its banner shows.
 */
export function storedPdfPath(invoice: Pick<Invoice, "pdf_path" | "reminder_count">): string | null {
  return invoice.pdf_path && !((invoice.reminder_count ?? 0) > 0) ? invoice.pdf_path : null;
}

/** An invoice's PDF for a download, an email or a bulk export: the stored file when there is one, else drawn now. */
export async function exportInvoicePdf(invoiceId: number): Promise<BuiltInvoicePdf | null> {
  const invoice = await getInvoice(invoiceId);
  if (!invoice) return null;
  const path = storedPdfPath(invoice);
  const client = path ? await getClient(invoice.client_id) : null;
  if (path && client) {
    try {
      const bytes = new Uint8Array(await readFile(path));
      return { bytes, invoice, client, reference: invoice.reference, fileStem: invoiceStem(invoice, client) };
    } catch (e) {
      logWarn("Stored invoice PDF unreadable, drawing it instead:", invoice.reference, e);
    }
  }
  return buildInvoicePdf(invoiceId);
}

/** Returns null when the quote, its client or the business profile is missing. */
export async function buildQuotePdf(quoteId: number): Promise<BuiltQuotePdf | null> {
  const [quote, lineItems, profile] = await Promise.all([
    getQuote(quoteId),
    getQuoteLineItems(quoteId),
    getBusinessProfile(),
  ]);
  if (!quote || !profile) return null;
  const client = await getClient(quote.client_id);
  if (!client) return null;

  const [addresses, project, template] = await Promise.all([
    quote.billing_address_id ? getClientAddresses(quote.client_id) : Promise.resolve([]),
    quote.project_id ? getProject(quote.project_id) : Promise.resolve(null),
    quote.template_id ? getInvoiceTemplate(quote.template_id) : Promise.resolve(null),
  ]);
  const billingAddress = addresses.find((a) => a.id === quote.billing_address_id) ?? null;

  const bytes = await renderToBytes(
    createElement(QuotePDF, {
      quote,
      lineItems,
      client,
      profile,
      billingAddress,
      projectName: project?.name,
      template: template ?? undefined,
    })
  );
  const reference = quote.reference.startsWith("DRAFT") ? "DRAFT" : quote.reference;
  const fileStem = documentPdfStem(
    "quote",
    { reference: quote.reference, status: quote.status, language: quote.language, date: quote.quote_date },
    client.name,
  );
  return { bytes, quote, client, reference, fileStem };
}
