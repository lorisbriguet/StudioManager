import { StyleSheet } from "@react-pdf/renderer";
import type { InvoiceTemplate } from "../../types/invoice-template";
import { PDF } from "./pdfPalette";

// A4: 595.28 x 841.89pt — QR bill: 210x105mm = 595.28x297.64pt
const QR_BILL_HEIGHT = 297.64;

/**
 * Style keys shared by the invoice and the quote, verified key-by-key
 * identical between the two documents' former StyleSheet.create blocks: all
 * 37 shared keys were byte-identical in both value and key order, and 0
 * keys shared the same name while differing in value. A handful of keys
 * are read by only one document — reminderBanner/qrBill/paymentSection/
 * paymentTitle by the invoice, validitySection/validityTitle by the quote —
 * kept here anyway since an unused style key costs nothing and this way
 * there is exactly one place documents' styling lives.
 */
const pdfStyles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 9,
    color: PDF.ink,
    flexDirection: "column",
    height: "100%",
  },
  // ── Content area (everything above the QR bill, when there is one) ──
  content: {
    paddingTop: 35,
    paddingHorizontal: 50,
    flex: 1,
  },
  // ── Title ──
  title: {
    fontFamily: "Helvetica-Bold",
    fontSize: 16,
    marginBottom: 10,
  },
  // Draft marking after the title: small, regular weight, muted (never the
  // template accent), so a draft is clear without shouting.
  titleDraft: {
    fontFamily: "Helvetica",
    fontSize: 10,
    letterSpacing: 1,
    color: PDF.muted,
  },
  // ── Header: business left, client right ──
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  // Both header blocks have a width, so a long name wraps inside its own block.
  businessInfo: {
    maxWidth: "46%",
    fontSize: 8,
    lineHeight: 1.4,
  },
  businessName: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    marginBottom: 2,
  },
  clientBlock: {
    maxWidth: "50%",
    // Left, so a name that wraps lines up with the address under it.
    textAlign: "left",
    fontSize: 9,
    lineHeight: 1.4,
  },
  clientName: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    marginBottom: 2,
  },
  // ── Meta info ──
  metaBlock: {
    marginBottom: 14,
  },
  metaRow: {
    flexDirection: "row",
    marginBottom: 2,
  },
  metaLabel: {
    width: 100,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
  },
  metaValue: {
    fontSize: 9,
  },
  // ── Table ──
  table: {
    marginTop: 8,
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: PDF.ink,
    paddingBottom: 4,
    marginBottom: 4,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: PDF.rule,
  },
  colDesignation: { flex: 1 },
  colRate: { width: 70, textAlign: "right" },
  colUnit: { width: 50, textAlign: "center" },
  colQty: { width: 50, textAlign: "right" },
  colAmount: { width: 80, textAlign: "right" },
  thText: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    textTransform: "uppercase",
  },
  // ── Totals ──
  totalsBlock: {
    marginTop: 10,
    alignItems: "flex-end",
  },
  vatNote: {
    fontSize: 7,
    color: PDF.muted,
    fontStyle: "italic",
    marginBottom: 4,
    textAlign: "right",
  },
  totalRow: {
    flexDirection: "row",
    width: 200,
    justifyContent: "space-between",
    paddingVertical: 2,
  },
  totalLabel: {
    color: PDF.muted,
  },
  grandTotalRow: {
    flexDirection: "row",
    width: 200,
    justifyContent: "space-between",
    paddingVertical: 4,
    borderTopWidth: 1.5,
    borderTopColor: PDF.ink,
    marginTop: 2,
  },
  grandTotalLabel: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
  },
  grandTotalValue: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
  },
  // ── Footer ──
  footer: {
    marginTop: 16,
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  // Invoice-only: the payment-terms block of the footer row.
  paymentSection: {
    fontSize: 8,
    lineHeight: 1.5,
  },
  paymentTitle: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    marginBottom: 2,
  },
  // Quote-only: the validity block of the footer row.
  validitySection: {
    fontSize: 8,
    lineHeight: 1.5,
  },
  validityTitle: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    marginBottom: 2,
  },
  thankYou: {
    fontSize: 8,
    color: PDF.muted,
    textAlign: "right",
    alignSelf: "flex-start",
  },
  notesBlock: {
    marginTop: 10,
    marginBottom: 4,
  },
  notesLabel: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    marginBottom: 2,
  },
  notesText: {
    fontSize: 8,
    color: PDF.textSecondary,
    lineHeight: 1.4,
  },
  bankSection: {
    fontSize: 8,
    lineHeight: 1.5,
  },
  bankTitle: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    marginBottom: 2,
  },
  pageNumber: {
    position: "absolute",
    bottom: 12,
    right: 50,
    fontSize: 7,
    color: PDF.faint,
  },
  // ── Reminder banner (invoice-only) ──
  reminderBanner: {
    backgroundColor: PDF.dangerBg,
    paddingVertical: 6,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: 2,
  },
  reminderText: {
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    color: PDF.dangerText,
    textTransform: "uppercase" as const,
    textAlign: "center" as const,
  },
  // ── QR bill (invoice-only) ──
  qrBill: {
    width: "100%",
    height: QR_BILL_HEIGHT,
  },
});

/** The bold face of each font a template can use (react-pdf names faces, not weights). */
const BOLD_FACE: Record<string, string> = {
  Helvetica: "Helvetica-Bold",
  "Times-Roman": "Times-Bold",
  Courier: "Courier-Bold",
};

/** The shared styles set in `family`: Helvetica and its bold become the template's faces. */
function inFont(family: string): typeof pdfStyles {
  const faces: Record<string, string> = { Helvetica: family, "Helvetica-Bold": BOLD_FACE[family] ?? family };
  return Object.fromEntries(
    Object.entries(pdfStyles).map(([key, style]) => {
      const face = "fontFamily" in style ? faces[style.fontFamily as string] : undefined;
      return [key, face ? { ...style, fontFamily: face } : style];
    })
  ) as typeof pdfStyles;
}

/**
 * Builds the stylesheet both documents use. Every key here was verified
 * key-by-key identical between the invoice's and the quote's former
 * stylesheets except for the five below, which both documents already
 * computed from `template` with the exact same defaults — that logic moves
 * here unchanged, still merged as `[base, override]` style arrays (matching
 * how react-pdf's `style` prop already accepted arrays in both documents,
 * and required for the golden snapshots: they record the `style` prop
 * verbatim, array or not).
 */
export function createDocumentStyles(template?: InvoiceTemplate) {
  const fontFamily = template?.font_family ?? "Helvetica";
  const accentColor = template?.accent_color ?? PDF.ink;
  const paddingTop = template?.margins_top ?? 35;
  const paddingHorizontal = template?.margins_right ?? 50; // use right margin for horizontal

  const base = inFont(fontFamily);

  return {
    ...base,
    page: [
      base.page,
      { fontFamily, fontSize: 9, color: PDF.ink, flexDirection: "column" as const, height: "100%" },
    ],
    content: [base.content, { paddingTop, paddingHorizontal, flex: 1 }],
    title: [base.title, { color: accentColor }],
    tableHeader: [base.tableHeader, { borderBottomColor: accentColor }],
    grandTotalRow: [base.grandTotalRow, { borderTopColor: accentColor }],
  };
}

export type DocumentStyles = ReturnType<typeof createDocumentStyles>;
