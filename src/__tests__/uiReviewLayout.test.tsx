import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { useRef } from "react";
import { BulkActionBar, Button, ListRow, MenuItem, Modal, Popover, Tag, Toaster, Tooltip } from "../components/ui";
import { ServiceRow } from "../components/network/ServiceRow";
import { OrgSwitcher } from "../components/layout/OrgSwitcher";
import { InvoiceStatusIcon } from "../components/dashboard/InvoiceWidgets";
import { useChartTheme } from "../hooks/useChartTheme";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";

const src = resolve(__dirname, "..");
const read = (p: string) => readFileSync(join(src, p), "utf8");
const tsx = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx") && !f.includes("__tests__"));

beforeEach(() => {
  vi.useFakeTimers();
  useAppStore.setState({ language: "EN" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("list rows", () => {
  it("ListRow is one full-width button with the shared hover, focus and selected looks", () => {
    const onClick = vi.fn();
    const { rerender } = render(<ListRow onClick={onClick}>F-2026-001</ListRow>);
    const row = screen.getByRole("button", { name: "F-2026-001" });
    expect(row).toHaveAttribute("type", "button");
    expect(row).toHaveClass("w-full", "rounded-md", "focus-accent", "hover:bg-[var(--color-hover-row)]");
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<ListRow selected>F-2026-001</ListRow>);
    expect(screen.getByRole("button")).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button")).toHaveClass("bg-accent-tint");
  });

  it("keeps an action beside the row's button, never inside it", () => {
    render(<ListRow action={<button type="button">Open</button>}>NAS</ListRow>);
    expect(screen.getByRole("button", { name: "NAS" })).not.toContainElement(screen.getByRole("button", { name: "Open" }));
  });

  it("a service is a ListRow with its open action", () => {
    render(<ServiceRow file={{ id: 1, label: "Admin page", path_or_url: "https://nas.example" } as never} />);
    expect(screen.getByRole("button", { name: "Admin page" })).toHaveClass("focus-accent", "text-left");
  });

  it("MenuItem shows the keyboard's row and something on the right", () => {
    render(<MenuItem active trailing="CHF 12.00">Adobe</MenuItem>);
    const row = screen.getByRole("button", { name: /Adobe/ });
    expect(row).toHaveClass("bg-[var(--color-hover-row)]");
    expect(row).toHaveTextContent("CHF 12.00");
  });

  it("no page or component builds a menu row by hand", () => {
    for (const f of tsx.filter((f) => !f.startsWith("components/ui/"))) {
      expect(read(f), f).not.toMatch(/\bMENU_ITEM\b/);
      expect(read(f), f).not.toMatch(/"w-full flex items-center gap-2 py-1\.5 text-left hover:/);
    }
  });
});

describe("organisation switcher", () => {
  it("fades its text when the sidebar collapses, and the initial stays in place", () => {
    useOrgStore.getState().applyRegistry({ version: 1, activeId: "o1", organisations: [{ id: "o1", name: "Studio", createdAt: "", prefs: null }] });
    const qc = new QueryClient();
    const ui = (collapsed: boolean) => <QueryClientProvider client={qc}><MemoryRouter><OrgSwitcher collapsed={collapsed} onCreate={() => {}} /></MemoryRouter></QueryClientProvider>;
    const { rerender } = render(ui(false));
    const button = screen.getByRole("button");
    const before = button.className;
    expect(screen.getByText("Studio")).toHaveClass("opacity-100");
    rerender(ui(true));
    expect(screen.getByText("Studio")).toHaveClass("opacity-0", "transition-opacity");
    expect(button.className).toBe(before);
  });
});

describe("tooltips", () => {
  const open = (el: HTMLElement) => {
    fireEvent.mouseEnter(el);
    wait(400);
  };

  it("stay while the pointer is over the bubble, and go after it leaves", () => {
    render(<Tooltip content="Open the page"><span>Row</span></Tooltip>);
    open(screen.getByText("Row"));
    const tip = screen.getByRole("tooltip");
    expect(tip).not.toHaveClass("pointer-events-none");
    fireEvent.mouseLeave(screen.getByText("Row"));
    wait(50);
    fireEvent.mouseEnter(tip);
    wait(1000);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.mouseLeave(tip);
    wait(100);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("a click on the bubble reaches neither the row under it nor an open popover", () => {
    const onRow = vi.fn();
    const onClose = vi.fn();
    function Panel() {
      const ref = useRef<HTMLDivElement>(null);
      return (
        <div onClick={onRow} onMouseDown={onRow} ref={ref}>
          <Popover anchor={ref} onClose={onClose}><Tooltip content="Hint"><span>In panel</span></Tooltip></Popover>
          <Tooltip content="Hint 2"><span>In row</span></Tooltip>
        </div>
      );
    }
    render(<Panel />);
    for (const name of ["In panel", "In row"]) {
      open(screen.getByText(name));
      fireEvent.mouseDown(screen.getByRole("tooltip"));
      fireEvent.click(screen.getByRole("tooltip"));
    }
    expect(onRow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("whenCut: only for text that does not fit", () => {
    render(<Tooltip content="A long name" whenCut><span className="truncate">A long name</span></Tooltip>);
    const el = screen.getByText("A long name");
    open(el);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.mouseLeave(el);
    Object.defineProperty(el, "scrollWidth", { configurable: true, value: 200 });
    open(el);
    expect(screen.getByRole("tooltip")).toHaveTextContent("A long name");
  });

  it("a button that cannot be used says why, and stays reachable by keyboard", () => {
    const onClick = vi.fn();
    render(<Button disabledReason="Exit test mode first" onClick={onClick}>Load</Button>);
    const button = screen.getByRole("button", { name: "Load" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    open(button);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Exit test mode first");
    expect(button).toHaveAccessibleDescription("Exit test mode first");
  });

  it("an icon with a meaning and a tag's remove button use it too", () => {
    render(<><InvoiceStatusIcon status="paid" /><Tag name="print" onRemove={() => {}} /></>);
    open(screen.getByRole("img"));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/paid/i);
    open(screen.getByRole("button"));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/print/);
  });

  it("no element has a native title, except a frame", () => {
    const intrinsic = /<(?!iframe\b)([a-z][a-z0-9]*|Table\.Td|Button)\b(?:[^<>]|=>|<(?=[= ]))*?\stitle=/g;
    for (const f of tsx.filter((f) => !/PDF|pdf\//.test(f))) expect(read(f).match(intrinsic), f).toBeNull();
  });
});

describe("behind an open dialog", () => {
  const dialog = (title: string, open = true) => <Modal open={open} onClose={() => {}} title={title}>x</Modal>;
  const isInert = (el: Element) => el.closest("[inert]") !== null;

  it("the page is inert until the dialog closes", () => {
    const ui = (open: boolean) => <><p>Page</p>{dialog("Receipt", open)}</>;
    const { rerender } = render(ui(true));
    expect(isInert(screen.getByText("Page"))).toBe(true);
    expect(isInert(screen.getByRole("dialog"))).toBe(false);
    rerender(ui(false));
    expect(isInert(screen.getByText("Page"))).toBe(false);
  });

  it("a dialog under another one is inert as well, whichever closes first", () => {
    const ui = (a: boolean, b: boolean) => <><p>Page</p>{dialog("Form", a)}{dialog("Discard?", b)}</>;
    const { rerender } = render(ui(true, false));
    rerender(ui(true, true));
    expect(isInert(screen.getByText("Form"))).toBe(true);
    expect(isInert(screen.getByText("Discard?"))).toBe(false);
    rerender(ui(false, true));
    expect(isInert(screen.getByText("Page"))).toBe(true);
    rerender(ui(false, false));
    expect(isInert(screen.getByText("Page"))).toBe(false);
  });

  it("toasts stay readable and clickable", () => {
    render(<><Toaster /><p>Page</p>{dialog("Form")}</>);
    expect(isInert(screen.getByText("Page"))).toBe(true);
    expect(isInert(document.querySelector('[role="alert"].sr-only')!)).toBe(false);
    expect(isInert(document.querySelector("section[aria-label]")!)).toBe(false);
  });
});

describe("page layout", () => {
  it("the bulk bar makes room at the end of the page while it shows", () => {
    const { container, rerender } = render(<BulkActionBar count={2} actions={[]} onClear={() => {}} />);
    expect(container.querySelector("[data-bulk-room]")).toHaveClass("h-15", "shrink-0");
    rerender(<BulkActionBar count={0} actions={[]} onClear={() => {}} />);
    expect(container.querySelector("[data-bulk-room]")).toBeNull();
  });

  it("in Projects the room is inside the list that scrolls", () => {
    const page = read("pages/ProjectsPage.tsx");
    expect(page.indexOf("<BulkActionBar")).toBeLessThan(page.indexOf("<SidePeek"));
  });

  it("task rows have the table row height", () => {
    expect(read("pages/TasksPage.tsx")).toMatch(/data-list-row\s+className=\{`flex items-center gap-3 px-4 py-1 min-h-10 /);
  });

  it("the dashboard cards line up with the title", () => {
    expect(read("pages/DashboardPage.tsx")).toContain("containerPadding={[0, 0]}");
  });

  it("charts take their tick size from the theme", () => {
    expect(renderHookValue()).toMatchObject({ tick: { fontSize: 10, fill: "var(--color-muted)" }, legendStyle: { fontSize: 12 } });
    for (const f of tsx) expect(read(f), f).not.toMatch(/tick=\{\{|wrapperStyle=\{\{ fontSize/);
  });

  it("a dragged row is above dialogs and under menus", () => {
    for (const f of ["pages/TasksPage.tsx", "components/workload/WorkloadTable.tsx"]) expect(read(f)).toContain("zIndex: isDragging ? 55 : undefined");
  });
});

function renderHookValue() {
  let value: unknown;
  function Probe() {
    value = useChartTheme();
    return null;
  }
  render(<Probe />);
  return value;
}
