import type { LineItemFields } from "./document";

export type InvoiceStatus = "draft" | "sent" | "paid" | "overdue" | "cancelled";

/** The statuses of an invoice that went out: only these count as revenue. */
export const COUNTED_INVOICE_STATUSES: readonly InvoiceStatus[] = ["sent", "paid", "overdue"];

export function isCountedInvoice(inv: { status: InvoiceStatus }): boolean {
  return COUNTED_INVOICE_STATUSES.includes(inv.status);
}

/**
 * True when the reference is a DRAFT- placeholder (real references like
 * "2026-001" are assigned when the invoice is sent). Only such invoices
 * are deletable — anything with a real reference must be cancelled instead.
 */
export function isDraftReference(reference: string): boolean {
  return reference.startsWith("DRAFT-");
}

export interface Invoice {
  id: number;
  reference: string;
  client_id: string;
  project_id: number | null;
  status: InvoiceStatus;
  language: "FR" | "EN";
  activity: string;
  activity_id: number | null;
  assignment: string;
  invoice_date: string;
  due_date: string | null;
  payment_terms_days: number;
  subtotal: number;
  discount_applied: number;
  discount_rate: number;
  discount_label: string;
  total: number;
  paid_date: string | null;
  contact_id: number | null;
  billing_address_id: number | null;
  currency: string;
  exchange_rate: number;
  chf_equivalent: number;
  po_number: string | null;
  pdf_path: string | null;
  from_quote_id: number | null;
  notes: string;
  reminder_count: number;
  last_reminder_date: string | null;
  template_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceLineItem extends LineItemFields {
  id: number;
  invoice_id: number;
}
