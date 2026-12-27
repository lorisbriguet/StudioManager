import { PDFDocument, rgb, degrees, StandardFonts } from "pdf-lib";
import { invoiceLabels, type InvoiceLanguage } from "../i18n/invoice-labels";

const STAMP_SIZE = 120;

/** Stamp every page diagonally across its middle: large, red, see-through. */
async function addVoidOverlay(pdfBytes: Uint8Array, text: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  // The text turns around its lower left corner: step back half its length
  // and half its height, both seen at 45 degrees.
  const halfLength = (font.widthOfTextAtSize(text, STAMP_SIZE) / 2) * Math.SQRT1_2;
  const halfHeight = (font.heightAtSize(STAMP_SIZE, { descender: false }) / 2) * Math.SQRT1_2;

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    page.drawText(text, {
      x: width / 2 - halfLength + halfHeight,
      y: height / 2 - halfLength - halfHeight,
      size: STAMP_SIZE,
      font,
      color: rgb(0.85, 0.1, 0.1),
      opacity: 0.25,
      rotate: degrees(45),
    });
  }

  return new Uint8Array(await doc.save());
}

/**
 * Apply post-processing to a generated PDF based on invoice state.
 * - Cancelled invoices get a VOID stamp, in the invoice's language
 */
export async function postProcessInvoicePdf(
  pdfBytes: Uint8Array,
  options: {
    isCancelled?: boolean;
    lang?: string | null;
  }
): Promise<Uint8Array> {
  let result = pdfBytes;

  if (options.isCancelled) {
    result = await addVoidOverlay(result, (invoiceLabels[options.lang as InvoiceLanguage] ?? invoiceLabels.FR).void_stamp);
  }

  return result;
}
