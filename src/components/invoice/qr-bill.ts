import type { Data } from "swissqrbill/types";
import type { Invoice } from "../../types/invoice";
import type { Client, ClientAddress } from "../../types/client";
import type { BusinessProfile } from "../../types/business-profile";

/** Generate a valid 27-digit QR reference from an invoice reference like "2026-001" */
export function toQRReference(ref: string): string {
  const digits = ref.replace(/\D/g, "");
  const padded = digits.padStart(26, "0");
  // Mod 10 recursive check digit (Swiss standard)
  const table = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5];
  let carry = 0;
  for (let i = 0; i < padded.length; i++) {
    carry = table[(carry + parseInt(padded[i], 10)) % 10];
  }
  const checkDigit = (10 - carry) % 10;
  return padded + checkDigit;
}

/** Check if IBAN is a QR-IBAN (institution 30000–31999) */
function isQRIBAN(iban: string): boolean {
  const clean = iban.replace(/\s/g, "");
  const iid = parseInt(clean.substring(4, 9), 10);
  return iid >= 30000 && iid <= 31999;
}

/**
 * Whether the invoice PDF should include a Swiss QR-bill payment part.
 * QR-bill payments are CHF-only, so the payment part renders only for CHF
 * invoices with an IBAN configured and the template's show_qr_bill toggle on.
 * A missing currency defaults to CHF, matching the PDF's display behavior.
 * A QR-IBAN needs a QR reference, which a draft doesn't have yet: a draft
 * paid to a QR-IBAN gets no payment part. Neither does a cancelled invoice.
 */
export function shouldRenderQrBill(
  invoice: Pick<Invoice, "currency" | "reference"> & Partial<Pick<Invoice, "status">>,
  profile: Pick<BusinessProfile, "iban" | "qr_iban">,
  showQrBill: boolean
): boolean {
  if (invoice.status === "cancelled") return false;
  if ((invoice.currency || "CHF") !== "CHF" || !profile.iban || !showQrBill) return false;
  return !(isDraft(invoice) && isQRIBAN(qrAccount(profile)));
}

/** A draft's reference is an internal id (DRAFT-<uuid>), never printed. */
function isDraft(invoice: Pick<Invoice, "reference">): boolean {
  return invoice.reference.startsWith("DRAFT");
}

/** The account the bill pays to: the QR-IBAN when there is one. */
function qrAccount(profile: Pick<BusinessProfile, "iban" | "qr_iban">): string {
  return (profile.qr_iban?.replace(/\s/g, "") || profile.iban).replace(/\s/g, "");
}

/** The longest text the QR-bill standard allows, by field. */
const QR_MAX = { name: 70, address: 70, city: 35, message: 140 } as const;
export type QrPayerField = "name" | "address" | "city";

/**
 * The payer named on the bill. Addresses have no country field and the bill
 * must name the payer's country, so it only names a payer whose address is
 * clearly Swiss (a four-digit postcode, optionally "CH-"): null for any other,
 * rather than a foreign address marked CH.
 */
function qrPayer(client: Client, billingAddress?: ClientAddress | null) {
  const addr = billingAddress ?? client;
  // Older clients keep "1000 Lausanne" in address_line2.
  const cityLine = (addr.postal_city || addr.address_line2 || "").trim();
  const swiss = cityLine.match(/^(?:CH\s*-?\s*)?(\d{4})\s+(\S.*)$/i);
  if (!swiss) return null;
  return {
    name: billingAddress?.billing_name || client.billing_name || client.name,
    address: addr.address_line1 || "",
    zip: swiss[1],
    city: swiss[2].trim(),
    country: "CH",
  };
}

/**
 * The first payer field too long for the QR-bill, with its limit. The bill
 * then leaves the payer empty; the invoice form warns about it.
 */
export function qrPayerOverLimit(
  client: Client,
  billingAddress?: ClientAddress | null
): { field: QrPayerField; max: number } | null {
  const payer = qrPayer(client, billingAddress);
  const field = payer && (["name", "address", "city"] as const).find((f) => payer[f].length > QR_MAX[f]);
  return field ? { field, max: QR_MAX[field] } : null;
}

/**
 * Build the swissqrbill Data object for an invoice. The debtor ("Payable by")
 * is the address printed on the invoice: its chosen billing address, else the
 * client's own. With no Swiss address, or one over the bill's limits, it is
 * left out, so the bill shows the empty box the payer fills in by hand.
 */
export function buildQRBillData(
  invoice: Invoice,
  client: Client,
  profile: BusinessProfile,
  billingAddress?: ClientAddress | null
): Data {
  const payer = qrPayerOverLimit(client, billingAddress) ? null : qrPayer(client, billingAddress);
  const account = qrAccount(profile);
  const needsQRRef = isQRIBAN(account);
  // A draft's message leaves out its internal reference.
  const message = [
    isDraft(invoice) ? null : invoice.reference,
    client.name,
    invoice.po_number ? `PO ${invoice.po_number}` : null,
  ]
    .filter(Boolean)
    .join(" - ")
    .slice(0, QR_MAX.message);

  return {
    creditor: {
      name: profile.owner_name,
      address: profile.address,
      zip: profile.postal_code,
      city: profile.city,
      country: profile.country || "CH",
      account,
    },
    currency: "CHF",
    amount: invoice.total,
    ...(needsQRRef
      ? { reference: toQRReference(invoice.reference) }
      : {}),
    message,
    ...(payer ? { debtor: payer } : {}),
  };
}
