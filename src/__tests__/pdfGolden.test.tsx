/**
 * Golden record of the invoice and quote PDF element trees.
 *
 * react-pdf renders these components straight to PDF bytes, so a refactor that
 * "looks equivalent" can still move text on a real invoice. These snapshots are
 * taken while the components are still untouched; any later change to them must
 * leave the snapshots byte-identical.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

vi.mock("@react-pdf/renderer", async () => {
  const { createElement } = await import("react");
  // The shape react-pdf passes when it calls a <Text render={...}> callback
  // while paginating a real PDF; fixed so the page-number text is stable.
  const PAGE_NUMBER_CONTEXT = { pageNumber: 1, totalPages: 2 };
  // JSON.stringify silently drops function-valued props (e.g. the
  // page-number `render` callback and the QR bill's `paint` callback),
  // which used to make them vanish from the snapshot without a trace.
  // Serialise every function as a named marker instead of dropping it.
  const serializeProps = (rest: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(
      Object.entries(rest).map(([key, value]) => [
        key,
        typeof value === "function" ? `[Function ${key}]` : value,
      ])
    );
  const el =
    (tag: string) =>
    ({ children, style, ...rest }: Record<string, unknown> & { children?: unknown; style?: unknown }) => {
      // The page-number Text elements pass no children, only a `render`
      // callback — invoke it with a fixed context so its actual output
      // (the "Page 1 / 2" text) is captured, not just the callback's marker.
      const renderProp = rest.render;
      const rendered =
        typeof renderProp === "function"
          ? (renderProp as (ctx: typeof PAGE_NUMBER_CONTEXT) => unknown)(PAGE_NUMBER_CONTEXT)
          : children;
      return createElement(
        "div",
        {
          "data-pdf": tag,
          "data-style": JSON.stringify(style ?? null),
          "data-props": JSON.stringify(serializeProps(rest)),
        },
        rendered as never
      );
    };
  return {
    Document: el("Document"),
    Page: el("Page"),
    View: el("View"),
    Text: el("Text"),
    Image: el("Image"),
    Svg: el("Svg"),
    G: el("G"),
    Path: el("Path"),
    Rect: el("Rect"),
    Line: el("Line"),
    Polygon: el("Polygon"),
    // InvoicePDF's QR bill goes through QRBillSvgRenderer, which draws via
    // <Canvas paint={...}>. Not in the brief's mock list — without it, react
    // fails to resolve the element type (undefined) and the QR-bill render
    // throws. Added here so the QR-bill branch can actually be exercised.
    // Note: `paint` is only serialized as the "[Function paint]" marker
    // above — it is never invoked here, so the QR bill's actual drawing
    // logic is NOT covered by these snapshots, only its container (the
    // fixed-height View) and the presence of the Canvas + paint prop.
    Canvas: el("Canvas"),
    StyleSheet: { create: (o: unknown) => o },
    Font: { register: () => {}, registerHyphenationCallback: () => {} },
  };
});

import { InvoicePDF } from "../components/invoice/InvoicePDF";
import { QuotePDF } from "../components/quote/QuotePDF";
import { useAppStore } from "../stores/app-store";
import {
  invoiceFixture,
  quoteFixture,
  clientFixture,
  profileFixture,
  templateFixture,
  lineItemsFixture,
  uniformLineItemsFixture,
  hiddenTemplateFixture,
  billingAddressFixture,
  contactNameFixture,
  vatExemptProfileFixture,
  enDraftQuoteFixture,
} from "./fixtures/pdfFixtures";

// formatDisplayDate reads the date format from the app store rather than a
// prop. Pin it explicitly so the snapshot text never depends on stored
// preferences leaking in from another test file.
beforeEach(() => {
  useAppStore.setState({ dateFormat: "dd.MM.yyyy" });
});

afterEach(cleanup);

/**
 * Canonicalise the Swiss thousands separator before snapshotting.
 *
 * `toLocaleString("de-CH")` returns U+2019 (’) on some ICU builds and a plain
 * apostrophe on others, so the same code snapshots differently on a developer
 * Mac and on a CI runner. That character comes from ICU's locale data, not
 * from anything this app decides, so pinning it would make the golden test
 * report version drift in Node as if the documents had changed. The layout,
 * which is what these snapshots exist to protect, is unaffected.
 */
function canonical(html: string): string {
  return html.replace(/(\d)[\u2019'](\d)/g, "$1\u2019$2");
}


describe("invoice PDF golden", () => {
  it("renders the standard invoice unchanged", () => {
    const { container } = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} projectName="Brand refresh" />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders a reminder invoice unchanged", () => {
    const { container } = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} reminderCount={2} />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders the collapsed global-rate table unchanged", () => {
    const { container } = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={uniformLineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders with a billing address override and contact name", () => {
    const { container } = render(
      <InvoicePDF
        invoice={invoiceFixture}
        lineItems={lineItemsFixture}
        client={clientFixture}
        profile={profileFixture}
        template={templateFixture}
        contactName={contactNameFixture}
        billingAddress={billingAddressFixture}
      />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders with all show_* template flags hidden (no QR bill)", () => {
    // hiddenTemplateFixture has show_qr_bill: 0, which is also the no-QR-bill
    // case: shouldRenderQrBill(invoice, profile, showQrBill) is false because
    // showQrBill is false, even though invoice.currency and profile.iban both
    // still satisfy the other two conditions.
    const { container } = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={hiddenTemplateFixture} projectName="Brand refresh" />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders with no template supplied (defaults)", () => {
    const { container } = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });
});

describe("quote PDF golden", () => {
  it("renders the standard quote unchanged", () => {
    const { container } = render(
      <QuotePDF quote={quoteFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} projectName="Brand refresh" />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders with a billing address override and contact name", () => {
    const { container } = render(
      <QuotePDF
        quote={quoteFixture}
        lineItems={lineItemsFixture}
        client={clientFixture}
        profile={profileFixture}
        template={templateFixture}
        contactName={contactNameFixture}
        billingAddress={billingAddressFixture}
      />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders with all show_* template flags hidden", () => {
    const { container } = render(
      <QuotePDF quote={quoteFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={hiddenTemplateFixture} projectName="Brand refresh" />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });

  it("renders an EN draft quote with VAT exemption", () => {
    const { container } = render(
      <QuotePDF quote={enDraftQuoteFixture} lineItems={lineItemsFixture} client={clientFixture} profile={vatExemptProfileFixture} template={templateFixture} />
    );
    expect(canonical(container.innerHTML)).toMatchSnapshot();
  });
});

// D6: the discount line printed the unrounded product (512.55 × 10 % =
// 51.254999…, shown as 51.25) while the stored total subtracts the rounded
// discount (51.26). The printed lines must add up to the stored total.
describe("discount line adds up to the total", () => {
  const subtotal = 512.55;
  const total = 461.29; // what the forms store: round2(512.55 - round2(51.255))

  it("on an invoice", () => {
    const { container } = render(
      <InvoicePDF invoice={{ ...invoiceFixture, subtotal, total }} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(container.textContent).toContain("- CHF 51.26");
    expect(container.textContent).not.toContain("51.25");
    expect(container.textContent).toContain("CHF 461.29");
  });

  it("on a quote", () => {
    const { container } = render(
      <QuotePDF quote={{ ...quoteFixture, subtotal, total }} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(container.textContent).toContain("- CHF 51.26");
    expect(container.textContent).not.toContain("51.25");
    expect(container.textContent).toContain("CHF 461.29");
  });
});

// R4P: a draft must not look like a final document. The title carries a small
// draft label in the document's language; issued documents carry none.
describe("draft marking on the page", () => {
  const titleText = (container: HTMLElement) =>
    container.querySelector('[data-pdf="Page"] [data-pdf="View"] > [data-pdf="Text"]')?.textContent ?? "";

  it("marks a French draft invoice FACTURE · BROUILLON and shows Brouillon as reference", () => {
    const draft = { ...invoiceFixture, reference: "DRAFT-0b6f1c2e", status: "draft" as const };
    const { container } = render(
      <InvoicePDF invoice={draft} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(titleText(container)).toBe("FACTURE  ·  BROUILLON");
    expect(container.textContent).toContain("RéférenceBrouillon");
    expect(container.textContent).not.toContain("DRAFT");
  });

  it("marks a draft-status quote that already has a real reference", () => {
    const draft = { ...quoteFixture, status: "draft" as const };
    const { container } = render(
      <QuotePDF quote={draft} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(titleText(container)).toBe("OFFRE  ·  BROUILLON");
    expect(container.textContent).toContain(quoteFixture.reference);
  });

  it("leaves issued invoices and quotes unmarked", () => {
    const inv = render(
      <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(titleText(inv.container)).toBe("FACTURE");
    cleanup();
    const qt = render(
      <QuotePDF quote={quoteFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
    );
    expect(titleText(qt.container)).toBe("OFFRE");
  });
});

// An organisation with an empty business profile printed a lone comma as the
// sender, and "IBAN:" with nothing after it.
describe("empty sender details", () => {
  const draw = (profile: Partial<typeof profileFixture>) =>
    render(
      <InvoicePDF invoice={{ ...invoiceFixture, currency: "EUR" }} lineItems={lineItemsFixture} client={clientFixture} profile={{ ...profileFixture, ...profile }} template={templateFixture} />
    ).container;
  /** The lines of the sender block: the first column of the header. */
  const senderLines = (container: HTMLElement) =>
    [...container.querySelectorAll('[data-pdf="View"]')]
      .find((v) => v.getAttribute("data-style")?.includes('"space-between"') && v.children.length === 2)!
      .children[0].querySelectorAll('[data-pdf="Text"]');

  it("prints no sender line and no bank block for an empty profile", () => {
    const container = draw({ owner_name: "", address: "", postal_code: "", city: "", email: "", phone: "", bank_name: "", iban: "", bic_swift: "" });
    expect(senderLines(container)).toHaveLength(0);
    expect(container.textContent).not.toContain("IBAN");
  });

  it("joins only the address parts that are filled in", () => {
    const lines = [...senderLines(draw({ address: "", phone: "" }))].map((l) => l.textContent);
    expect(lines).toEqual(["Sacha Delacroix", "1201 Geneve", "hello@delacroix-design.example"]);
  });

  it("prints the IBAN when the bank has no name", () => {
    expect(draw({ bank_name: "" }).textContent).toContain("IBAN: CH93 0076 2011 6238 5295 7");
  });

  it("prints no empty IBAN line", () => {
    const text = draw({ iban: "" }).textContent;
    expect(text).toContain("Banque Cantonale Fictive");
    expect(text).not.toContain("IBAN");
  });
});

// A 94-character billing name ran over the sender and off the page: both
// blocks need a width for their text to wrap.
it("keeps the sender and the client side by side", () => {
  const { container } = render(
    <InvoicePDF invoice={invoiceFixture} lineItems={lineItemsFixture} client={clientFixture} profile={profileFixture} template={templateFixture} />
  );
  const header = [...container.querySelectorAll('[data-pdf="View"]')]
    .find((v) => v.getAttribute("data-style")?.includes('"space-between"') && v.children.length === 2)!;
  const widths = [...header.children].map((c) => parseFloat(JSON.parse(c.getAttribute("data-style")!).maxWidth));
  expect(widths[0] + widths[1]).toBeLessThan(100);
  // A wrapped name lines up with the address lines under it.
  expect(JSON.parse(header.children[1].getAttribute("data-style")!).textAlign).toBe("left");
});
