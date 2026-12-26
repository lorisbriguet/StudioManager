import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { DragEndEvent } from "@dnd-kit/core";
import { LineItemsTable } from "../components/shared/LineItemsTable";
import { makeLineItem, useLineItemForm, type LineItem } from "../lib/lineItems";
import { useAppStore } from "../stores/app-store";

/**
 * Renders LineItemsTable wired through the real useLineItemForm hook, the
 * same way InvoiceFormPage/QuoteFormPage do — including the parent pattern of
 * wrapping onDragEnd with dirty tracking (spy stands in for markDirty).
 */
function Harness({
  initial,
  onReorderCommit,
}: {
  initial: LineItem[];
  onReorderCommit?: () => void;
}) {
  const form = useLineItemForm(initial);
  return (
    <LineItemsTable
      items={form.items}
      lineItemIds={form.lineItemIds}
      sensors={form.sensors}
      onDragEnd={(e: DragEndEvent) => {
        form.handleDragEnd(e);
        onReorderCommit?.();
      }}
      onAdd={form.addItem}
      onRemove={form.removeItem}
      onUpdate={form.updateItem}
      subtotal={0}
      discountRate={0}
      discountAmount={0}
      total={0}
    />
  );
}

function makeItems() {
  return [
    makeLineItem({ designation: "Alpha" }),
    makeLineItem({ designation: "Beta" }),
    makeLineItem({ designation: "Gamma" }),
  ];
}

/** Designation inputs are the only textboxes; their values reflect row order. */
function rowOrder(): string[] {
  return screen
    .getAllByRole("textbox")
    .map((el) => (el as HTMLInputElement).value);
}

describe("LineItemsTable move up/down buttons", () => {
  beforeEach(() => {
    useAppStore.setState({ language: "EN" });
  });

  it("move down swaps a row with its next neighbor", () => {
    render(<Harness initial={makeItems()} />);
    expect(rowOrder()).toEqual(["Alpha", "Beta", "Gamma"]);

    fireEvent.click(screen.getAllByLabelText("Move down")[0]);
    expect(rowOrder()).toEqual(["Beta", "Alpha", "Gamma"]);
  });

  it("move up swaps a row with its previous neighbor", () => {
    render(<Harness initial={makeItems()} />);

    fireEvent.click(screen.getAllByLabelText("Move up")[2]);
    expect(rowOrder()).toEqual(["Alpha", "Gamma", "Beta"]);
  });

  it("disables move up on the first row and move down on the last row, keeping buttons rendered", () => {
    render(<Harness initial={makeItems()} />);

    const ups = screen.getAllByLabelText("Move up");
    const downs = screen.getAllByLabelText("Move down");
    // Buttons render on every row for stable layout
    expect(ups).toHaveLength(3);
    expect(downs).toHaveLength(3);

    expect(ups[0]).toBeDisabled();
    expect(ups[1]).not.toBeDisabled();
    expect(ups[2]).not.toBeDisabled();
    expect(downs[0]).not.toBeDisabled();
    expect(downs[1]).not.toBeDisabled();
    expect(downs[2]).toBeDisabled();
  });

  it("commits button reorders through onDragEnd so parent dirty wrappers fire", () => {
    const commitSpy = vi.fn();
    render(<Harness initial={makeItems()} onReorderCommit={commitSpy} />);

    fireEvent.click(screen.getAllByLabelText("Move down")[0]);
    expect(commitSpy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByLabelText("Move up")[2]);
    expect(commitSpy).toHaveBeenCalledTimes(2);
  });
});

// Review finding D20: a line can't go below zero (credits aren't modelled).
describe("LineItemsTable negative values", () => {
  beforeEach(() => {
    useAppStore.setState({ language: "EN" });
  });

  it("clamps a negative quantity to 0 and recomputes the amount", () => {
    render(<Harness initial={[makeLineItem({ designation: "A", rate: 38.5, quantity: 2, amount: 77 })]} />);
    const qty = screen.getByLabelText("Qty") as HTMLInputElement;
    expect(qty.min).toBe("0");
    fireEvent.change(qty, { target: { value: "-3" } });
    expect(qty.value).toBe("0");
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("0");
  });

  it("clamps a negative amount to 0", () => {
    render(<Harness initial={[makeLineItem({ designation: "A", amount: 10 })]} />);
    const amount = screen.getByLabelText("Amount") as HTMLInputElement;
    expect(amount.min).toBe("0");
    fireEvent.change(amount, { target: { value: "-5" } });
    expect(amount.value).toBe("0");
  });
});

describe("LineItemsTable refuses negative numbers", () => {
  beforeEach(() => {
    useAppStore.setState({ language: "EN" });
  });
  const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

  it("keeps a negative rate at 0", () => {
    render(<Harness initial={[makeLineItem({ designation: "Alpha", rate: 100, amount: 100 })]} />);
    fireEvent.change(input("Rate"), { target: { value: "-50" } });
    expect(input("Rate").value).toBe("0");
    expect(input("Amount").value).toBe("0");
  });

  it("still empties the rate", () => {
    render(<Harness initial={[makeLineItem({ designation: "Alpha", rate: 100, amount: 100 })]} />);
    fireEvent.change(input("Rate"), { target: { value: "" } });
    expect(input("Rate").value).toBe("");
  });

  // Typing a minus empties a number field, which falls back to 0; the next digit gave "01".
  it.each(["Qty", "Amount"])("%s drops the zero left by a refused minus", (label) => {
    render(<Harness initial={[makeLineItem({ designation: "Alpha", quantity: 3, amount: 30 })]} />);
    fireEvent.change(input(label), { target: { value: "" } });
    expect(input(label).value).toBe("0");
    fireEvent.change(input(label), { target: { value: "01" } });
    expect(input(label).value).toBe("1");
  });

  it("leaves a decimal being typed alone", () => {
    render(<Harness initial={[makeLineItem({ designation: "Alpha", quantity: 3 })]} />);
    fireEvent.change(input("Qty"), { target: { value: "0.50" } });
    expect(input("Qty").value).toBe("0.50");
  });
});

describe("LineItemsTable Add line", () => {
  beforeEach(() => {
    useAppStore.setState({ language: "EN" });
  });

  it("puts the focus in the new row's designation", () => {
    render(<Harness initial={makeItems()} />);
    fireEvent.click(screen.getByRole("button", { name: "Add line" }));
    const fields = screen.getAllByRole("textbox");
    expect(fields).toHaveLength(4);
    expect(fields[3]).toHaveFocus();
  });

  it("leaves the focus alone when it opens", () => {
    render(<Harness initial={makeItems()} />);
    for (const field of screen.getAllByRole("textbox")) expect(field).not.toHaveFocus();
  });
});
