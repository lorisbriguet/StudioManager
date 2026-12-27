import { describe, it, expect } from "vitest";
import { pdf } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import { InvoicePDF } from "../components/invoice/InvoicePDF";
import { createDocumentStyles } from "../components/pdf/documentStyles";
import {
  invoiceFixture,
  lineItemsFixture,
  clientFixture,
  profileFixture,
  templateFixture,
} from "./fixtures/pdfFixtures";

// The template editor redraws one react-pdf document in place, with the real
// renderer: these run it for real, not through the golden tests' stand-ins.

interface PdfNode {
  type: string;
  value?: string;
  children?: PdfNode[];
}

function texts(node: PdfNode | null | undefined): string[] {
  if (!node) return [];
  return [...(node.value !== undefined ? [node.value] : []), ...(node.children ?? []).flatMap(texts)];
}

const doc = (columns: string[]) =>
  (
    <InvoicePDF
      invoice={invoiceFixture}
      lineItems={lineItemsFixture}
      client={clientFixture}
      profile={profileFixture}
      template={{ ...templateFixture, columns: JSON.stringify(columns) }}
    />
  ) as ReactElement<DocumentProps>;

describe("template preview", () => {
  it("prints each column once after the columns are reordered", () => {
    const instance = pdf(doc(["designation", "rate", "unit", "qty", "amount"]));
    const printed = () => texts((instance as unknown as { container: { document: PdfNode } }).container.document).sort();
    const before = printed();
    expect(before.length).toBeGreaterThan(10);

    instance.updateContainer(doc(["qty", "designation", "amount", "rate", "unit"]));
    expect(printed()).toEqual(before);
  });
});

describe("template font", () => {
  const fonts = (family?: string) => {
    const styles = createDocumentStyles(family ? { ...templateFixture, font_family: family } : undefined);
    return [...new Set(JSON.stringify(styles).match(/(?<="fontFamily":")[^"]+/g))].sort();
  };

  it("sets titles and labels in the template's own bold face", () => {
    // The page style is [base, override]: the base's Helvetica never prints.
    expect(fonts("Times-Roman").filter((f) => f !== "Helvetica")).toEqual(["Times-Bold", "Times-Roman"]);
    expect(fonts("Courier").filter((f) => f !== "Helvetica")).toEqual(["Courier", "Courier-Bold"]);
  });

  it("sets the draft label in the template's font", () => {
    const styles = createDocumentStyles({ ...templateFixture, font_family: "Times-Roman" });
    expect(styles.titleDraft.fontFamily).toBe("Times-Roman");
  });

  it("keeps Helvetica and its bold by default", () => {
    expect(fonts()).toEqual(["Helvetica", "Helvetica-Bold"]);
  });
});
