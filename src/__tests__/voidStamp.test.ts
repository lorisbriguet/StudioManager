import { describe, it, expect, vi } from "vitest";
import { PDFDocument, PDFPage } from "pdf-lib";
import { postProcessInvoicePdf } from "../lib/pdfPostProcess";
import { shouldRenderQrBill } from "../components/invoice/qr-bill";

// A cancelled invoice is stamped in its own language, across the page's middle,
// and has no payment part left to pay.

async function stamp(lang: "EN" | "FR") {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const drawText = vi.spyOn(PDFPage.prototype, "drawText");
  await postProcessInvoicePdf(new Uint8Array(await doc.save()), { isCancelled: true, lang });
  const [text] = drawText.mock.calls[0];
  drawText.mockRestore();
  return text;
}

describe("cancelled invoice PDF", () => {
  it("is stamped in the invoice's language", async () => {
    expect(await stamp("FR")).toBe("ANNULÉE");
    expect(await stamp("EN")).toBe("VOID");
  });

  it("has no QR payment part", () => {
    const profile = { iban: "CH9300762011623852957", qr_iban: "" };
    const invoice = { currency: "CHF" as const, reference: "2026-001" };
    expect(shouldRenderQrBill({ ...invoice, status: "sent" }, profile, true)).toBe(true);
    expect(shouldRenderQrBill({ ...invoice, status: "cancelled" }, profile, true)).toBe(false);
  });
});
