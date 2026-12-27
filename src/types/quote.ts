import type { LineItemFields } from "./document";

export type QuoteStatus = "draft" | "sent" | "accepted" | "rejected" | "expired";

export interface Quote {
  id: number;
  reference: string;
  client_id: string;
  project_id: number | null;
  status: QuoteStatus;
  language: "FR" | "EN";
  activity: string;
  activity_id: number | null;
  assignment: string;
  quote_date: string;
  valid_until: string | null;
  subtotal: number;
  discount_applied: number;
  discount_rate: number;
  total: number;
  /** What the amounts are in; the CHF value is worked out on the invoice. */
  currency: string;
  billing_address_id: number | null;
  converted_to_invoice_id: number | null;
  converted_to_project_id: number | null;
  notes: string;
  template_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface QuoteLineItem extends LineItemFields {
  id: number;
  quote_id: number;
}
