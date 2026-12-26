import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Button } from "../components/ui/Button";
import { Checkbox } from "../components/ui/Checkbox";
import { IconButton } from "../components/ui/IconButton";
import { ICONS } from "../components/ui/icons";
import { Input } from "../components/ui/Input";
import { SearchBar } from "../components/ui/SearchBar";
import { Toaster } from "../components/ui/Toaster";
import { Toggle } from "../components/ui/Toggle";
import { ErrorCallout } from "../components/shared/ErrorCallout";
import { shortWeekdayNames } from "../lib/monthNames";
import { notify, resetNotifyDedupe } from "../lib/notify";
import { plural } from "../i18n/plural";
import { uiLabels } from "../i18n/ui";
import { useAppStore } from "../stores/app-store";

vi.mock("../lib/log", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

const src = resolve(__dirname, "..");
const read = (p: string) => readFileSync(join(src, p), "utf8");

beforeEach(() => {
  useAppStore.setState({ language: "EN" });
  resetNotifyDedupe();
});
afterEach(cleanup);

describe("text that must not be corrected", () => {
  const off = (el: HTMLElement) => {
    expect(el).toHaveAttribute("spellcheck", "false");
    expect(el).toHaveAttribute("autocorrect", "off");
    expect(el).toHaveAttribute("autocapitalize", "off");
  };

  it("the search field turns macOS corrections off", () => {
    render(<SearchBar value="" onChange={() => {}} />);
    off(screen.getByRole("textbox"));
  });

  it("an Input marked verbatim does too, with or without a wrapper; others keep them", () => {
    render(
      <>
        <Input verbatim aria-label="host" />
        <Input verbatim unit="CHF" aria-label="code" />
        <Input aria-label="title" />
      </>
    );
    off(screen.getByLabelText("host"));
    off(screen.getByLabelText("code"));
    expect(screen.getByLabelText("title")).not.toHaveAttribute("autocorrect");
  });
});

describe("error toasts", () => {
  it("are announced assertively, other toasts are not", async () => {
    render(<Toaster />);
    await act(async () => notify.success("Invoice saved"));
    const region = document.querySelector('[role="alert"].sr-only')!;
    expect(region).not.toBeNull();
    expect(region).toHaveTextContent("");
    await act(async () => notify.error("Couldn't save the invoice", new Error("disk I/O error")));
    expect(region).toHaveTextContent("Couldn't save the invoice");
    expect(region).not.toHaveTextContent("disk I/O error");
  });
});

describe("ErrorCallout", () => {
  it("shows the plain message and keeps the cause for Copy details", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<ErrorCallout message="Couldn't open this link" cause={new Error("ENOENT /x")} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Couldn't open this link");
    expect(alert).not.toHaveTextContent("ENOENT");
    fireEvent.click(screen.getByRole("button", { name: "Copy details" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("ENOENT /x"));
  });
});

describe("one disabled look", () => {
  it("every shared component dims to 50%", () => {
    for (const f of readdirSync(join(src, "components/ui")).filter((n) => n.endsWith(".tsx"))) {
      const other = read(`components/ui/${f}`).match(/disabled:opacity-(?!50\b)\d+/g);
      expect(other, f).toBeNull();
    }
  });

  it("a disabled labelled checkbox dims its box and its text once each", () => {
    render(<Checkbox label="Show income" disabled />);
    const text = screen.getByText("Show income");
    expect(text.className).toContain("opacity-50");
    expect(text.closest("label")!.className).not.toContain("opacity");
  });
});

describe("pressed state", () => {
  it("buttons and icon buttons answer the press", () => {
    render(
      <>
        <Button>Save</Button>
        <Button variant="secondary">Cancel</Button>
        <Button variant="outline">Export</Button>
        <Button variant="danger">Remove</Button>
        <Button variant="link">View</Button>
        <IconButton icon={ICONS.close} label="Close" />
      </>
    );
    for (const b of screen.getAllByRole("button")) expect(b.className, b.textContent || "icon").toMatch(/\bactive:/);
  });
});

describe("the switch's knob", () => {
  it("uses the colour that reads on the accent while on", () => {
    const { rerender } = render(<Toggle checked onChange={() => {}} ariaLabel="x" />);
    const knob = () => screen.getByRole("switch").querySelector("span")!;
    expect(knob().className).toContain("bg-on-accent");
    rerender(<Toggle checked={false} onChange={() => {}} ariaLabel="x" />);
    expect(knob().className).toContain("bg-white");
  });
});

describe("weekday names", () => {
  it("follow the app language, Monday first", () => {
    expect(shortWeekdayNames("EN")).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(shortWeekdayNames("FR")).toEqual(["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]);
  });

  it("the busiest-day chart has no fixed English names", () => {
    expect(read("components/dashboard/TaskWidgets.tsx")).not.toMatch(/"Mon", "Tue"/);
  });
});

describe("counts in French", () => {
  it("0 takes the singular on every list", () => {
    useAppStore.setState({ language: "FR" });
    const t = uiLabels.FR;
    expect(plural(0, t.invoices_count_one, t.invoices_count_other)).toBe("0 facture");
    expect(plural(0, t.expenses_count_one, t.expenses_count_other)).toBe("0 dépense");
    expect(plural(2, t.incomes_count_one, t.incomes_count_other)).toBe("2 entrées");
    expect(plural(0, t.resources_count_one, t.resources_count_other)).toBe("0 ressource");
    expect(plural(1, t.net_nas_drives_ok_one, t.net_nas_drives_ok_other)).toBe("1 disque sain");
    expect(plural(0, t.check_changed_lines_one, t.check_changed_lines_other)).toBe("0 ligne modifiée");
  });
});

describe("the wiki article title", () => {
  it("shows keyboard focus", () => {
    const page = read("pages/WikiPage.tsx");
    const field = page.slice(page.indexOf("aria-label={t.wiki_article_title}"));
    expect(field.slice(0, field.indexOf("/>"))).toContain("focus-accent");
  });
});

describe("reduced motion", () => {
  it("script-driven motion asks lib/motion, which knows the app's own setting", () => {
    expect(read("components/agents/Conversation.tsx")).not.toContain('behavior: "smooth"');
    expect(read("components/wiki/GraphView.tsx")).not.toContain("prefers-reduced-motion");
  });
});
