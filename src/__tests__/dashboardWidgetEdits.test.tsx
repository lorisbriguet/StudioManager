import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent, act, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import type { LayoutItem } from "react-grid-layout";

vi.mock("../lib/log", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));
// The real grid needs layout measurements the test DOM does not have.
vi.mock("react-grid-layout", () => ({
  ResponsiveGridLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useContainerWidth: () => ({ width: 1400, containerRef: { current: null }, mounted: true }),
  verticalCompactor: {},
}));
vi.mock("react-grid-layout/css/styles.css", () => ({}));
vi.mock("../db/hooks/useClients", () => ({ useClients: () => ({ data: [{ id: 1 }] }) }));
vi.mock("../components/dashboard/widgets", () => ({ renderWidget: (type: string) => <p>{type}</p> }));
vi.mock("../components/dashboard/VatThresholdCallout", () => ({ VatThresholdCallout: () => null }));

const preset = vi.hoisted(() => ({
  id: 3,
  name: "Financial",
  is_builtin: 1,
  layout_json: JSON.stringify({
    widgets: [{ id: "w-kpi-net", type: "kpi-net" }, { id: "w-kpi-balance", type: "kpi-balance" }],
    layout: [
      { i: "w-kpi-net", x: 0, y: 0, w: 6, h: 2, minW: 2, minH: 2 },
      { i: "w-kpi-balance", x: 6, y: 0, w: 6, h: 2, minW: 2, minH: 2 },
    ],
    cols: 12,
  }),
}));
vi.mock("../db/hooks/useDashboardPresets", () => {
  const mut = () => ({ mutate: () => {}, mutateAsync: async () => 0, isPending: false });
  return { useDashboardPresets: () => ({ data: [preset] }), useCreateDashboardPreset: mut, useUpdateDashboardPreset: mut, useDeleteDashboardPreset: mut };
});

import { useDashboardStore, WIDGET_CATALOG, type DashboardWidget } from "../stores/dashboard-store";
import { useUndoStore } from "../stores/undo-store";
import { useAppStore } from "../stores/app-store";
import { DashboardPage } from "../pages/DashboardPage";
import { notify, TOAST_DURATION } from "../lib/notify";
import { Toaster } from "../components/ui/Toaster";

const saved = JSON.parse(preset.layout_json) as { widgets: DashboardWidget[]; layout: LayoutItem[] };
const store = () => useDashboardStore.getState();

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ language: "EN" });
  useUndoStore.setState({ stack: [], redoStack: [] });
  store().setActivePreset(preset.id, preset.name, saved.widgets, saved.layout);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderPage = () => render(<MemoryRouter><DashboardPage /></MemoryRouter>);
const presetButton = () => screen.getByRole("button", { name: /^Presets:/ });

describe("removing a dashboard widget", () => {
  it("can be undone with Cmd+Z, back in its place, and redone", async () => {
    renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(store().widgets).toHaveLength(1);

    const [action] = useUndoStore.getState().stack;
    expect(action).toBeDefined();
    await act(async () => { await action.execute(); });
    expect(store().widgets.map((w) => w.id).sort()).toEqual(["w-kpi-balance", "w-kpi-net"]);
    expect(store().layout.find((l) => l.i === "w-kpi-net")).toMatchObject({ x: 0, y: 0, w: 6, h: 2 });

    await act(async () => { await action.redo!(); });
    expect(store().widgets.map((w) => w.id)).toEqual(["w-kpi-balance"]);
  });
});

describe("the Add panel", () => {
  const addButton = () => screen.getAllByRole("button", { name: "Add" })[0];
  const panelOpen = () => screen.queryByRole("heading", { name: "Add" }) !== null;

  it("closes on Escape and gives focus back to its button", () => {
    renderPage();
    fireEvent.click(addButton());
    expect(panelOpen()).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(panelOpen()).toBe(false);
    expect(document.activeElement).toBe(addButton());
  });

  it("stays when a menu above it took the Escape", () => {
    renderPage();
    fireEvent.click(addButton());
    const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    e.preventDefault();
    document.body.dispatchEvent(e);
    expect(panelOpen()).toBe(true);
  });
});

describe("the preset's name", () => {
  it("says modified after a move, a removal or an addition alike", () => {
    renderPage();
    expect(presetButton()).toHaveTextContent(/^Presets:Financial$/);

    act(() => store().setLayout([{ ...saved.layout[0], h: 3 }, saved.layout[1]]));
    expect(presetButton()).toHaveTextContent("Financial (modified)");
    act(() => store().setLayout(saved.layout));
    expect(presetButton()).toHaveTextContent(/^Presets:Financial$/);

    act(() => store().removeWidget("w-kpi-net"));
    expect(presetButton()).toHaveTextContent("Financial (modified)");
    act(() => store().restoreWidget(saved.widgets[0], saved.layout[0]));
    expect(presetButton()).toHaveTextContent(/^Presets:Financial$/);

    act(() => store().addWidget("top-client"));
    expect(presetButton()).toHaveTextContent("Financial (modified)");
  });
});

describe("unpaid invoices widget", () => {
  it("opens tall enough for three invoices, and never below two", () => {
    // Rows of 40px with 16px between; the card's padding and title take 64px,
    // an invoice 48px and the gap between two 8px.
    const list = (h: number) => h * 40 + (h - 1) * 16 - 64;
    const entry = WIDGET_CATALOG.find((w) => w.type === "unpaid-invoices")!;
    expect(list(entry.defaultH)).toBeGreaterThanOrEqual(3 * 48 + 2 * 8);
    expect(list(entry.minH!)).toBeGreaterThanOrEqual(2 * 48 + 8);
  });
});

describe("the Action undone toast", () => {
  it("goes away with the pointer still resting where Undo was clicked", async () => {
    vi.useFakeTimers();
    render(<Toaster />);
    await act(async () => { notify.undo("Row deleted", () => {}); await vi.advanceTimersByTimeAsync(50); });
    const undo = within(screen.getByText("Row deleted").closest("li")!).getByRole("button", { name: "Undo" });
    fireEvent.mouseEnter(undo.closest("ol")!);
    fireEvent.mouseMove(undo.closest("ol")!);
    fireEvent.click(undo);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(screen.getByText("Action undone")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(TOAST_DURATION.success + 500); });
    // Its exit animation starts once the dismissal has rendered.
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(screen.queryByText("Action undone")).toBeNull();
  });
});
