import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Button, CONTROL_BOX, FORM_WIDTH, FilterChip, IconButton, ICONS, Input, PageHeader, SegmentedControl, Textarea } from "../components/ui";
import { SettingsPage } from "../pages/SettingsPage";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { THEMES, getThemeById } from "../lib/themes";
import { contrastRatio, onColorFor, relativeLuminance } from "../lib/themeTokens";

// The seven visual choices of the UI review (3.6.0).
const read = (p: string) => readFileSync(join(resolve(__dirname, ".."), p), "utf8");
const INPUT_BORDER = "border-[var(--color-input-border)]";

beforeEach(() => {
  useAppStore.setState({ language: "EN" });
  useOrgStore.getState().applyRegistry({ version: 1, activeId: "o1", organisations: [{ id: "o1", name: "Atelier", createdAt: "", prefs: null }] });
});
afterEach(cleanup);

describe("control height: 28px, text stays 12px (A-08, C-02)", () => {
  it("the shared box, icon buttons and segments follow together", () => {
    expect(CONTROL_BOX).toBe("px-2.5 py-1.25 text-xs leading-4 border");
    render(<IconButton icon={ICONS.edit} label="Edit" onClick={() => {}} />);
    expect(screen.getByRole("button", { name: "Edit" }).className).toContain("w-7 h-7");
    render(<SegmentedControl aria-label="View" value="a" onChange={() => {}} options={[{ value: "a", label: "Month" }, { value: "b", label: "Week" }]} />);
    // 2px track, 3px padding, 1px border, 16px line: 28 in total
    expect(screen.getByRole("radio", { name: "Week" }).className).toContain("py-0.75");
  });
});

describe("edges: fields and the selected segment take the checkbox edge (A-04)", () => {
  it("fields, outline buttons and filter chips", () => {
    render(<>
      <Input aria-label="Name" /><Textarea aria-label="Notes" /><Button variant="outline">Export</Button>
      <FilterChip active={false}>Paid</FilterChip>
    </>);
    for (const el of [screen.getByLabelText("Name"), screen.getByLabelText("Notes"), screen.getByText("Export"), screen.getByText("Paid")]) {
      expect(el.className).toMatch(/(^| )border-checkbox-border( |$)/);
      expect(el.className).not.toContain(INPUT_BORDER);
    }
  });

  it("the composer frame", () => {
    render(<Textarea variant="composer" aria-label="Message" />);
    expect(screen.getByLabelText("Message").closest(".rounded-xl")!.className).toContain("border-checkbox-border");
  });

  it("only the selected segment", () => {
    render(<SegmentedControl aria-label="View" value="a" onChange={() => {}} options={[{ value: "a", label: "Month" }, { value: "b", label: "Week" }]} />);
    expect(screen.getByRole("radio", { name: "Month" }).className).toContain("border-checkbox-border");
    expect(screen.getByRole("radio", { name: "Month" }).className).not.toContain("border-transparent");
    expect(screen.getByRole("radio", { name: "Week" }).className).toContain("border-transparent");
  });
});

describe("dark colours", () => {
  it("Default Dark: a lighter slate, and a selection that shows on the sidebar (D-02)", () => {
    const c = getThemeById("default-dark")!.colors;
    expect([c.accent, c.accentLight]).toEqual(["#94a3b8", "#2c3646"]);
    expect(contrastRatio(onColorFor(c.accent), c.accent)).toBeGreaterThanOrEqual(6.5);
    expect(contrastRatio(c.accentLight, c.sidebar)).toBeGreaterThanOrEqual(1.3);
  });

  it("no dark theme's sidebar has the page's colour; the three that did are darker (D-05)", () => {
    for (const t of THEMES.filter((x) => x.mode === "dark")) expect(t.colors.sidebar, t.id).not.toBe(t.colors.bg);
    for (const id of ["nord", "catppuccin", "tokyo-night"]) {
      const c = getThemeById(id)!.colors;
      expect(relativeLuminance(c.sidebar), id).toBeLessThan(relativeLuminance(c.bg));
    }
  });
});

describe("the page title starts at one point (L-02)", () => {
  it("the back arrow hangs in the page margin, except in a bar or a peek panel", () => {
    const back = () => screen.getByRole("button", { name: "Back" }).className;
    render(<PageHeader title="Acme" back={() => {}} />);
    expect(back()).toContain("-ml-8");
    cleanup();
    render(<PageHeader compact title="Acme" back={() => {}} />);
    expect(back()).not.toContain("-ml-8");
    cleanup();
    render(<PageHeader as="h2" title="Acme" back={() => {}} />);
    expect(back()).not.toContain("-ml-8");
  });

  it("nothing comes before the calendar's title", () => {
    expect(read("pages/CalendarPage.tsx")).not.toContain("leading=");
  });

  it.each(["pages/SettingsPage.tsx", "pages/ProfilePage.tsx"])("%s: the title is a PageHeader above both columns", (f) => {
    expect(read(f)).toContain("<PageHeader title={t.");
    expect(read(f)).not.toContain("SidebarTitle");
  });
});

describe("settings width (L-05)", () => {
  const widthOf = (category: string) => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[`/settings?category=${category}`]}><SettingsPage /></MemoryRouter></QueryClientProvider>);
    return screen.getByTestId("settings-content").className;
  };
  it.each(["general", "appearance", "suppliers"])("%s: the form width", (c) => expect(widthOf(c)).toBe(FORM_WIDTH));
  it.each(["categories", "time_entries"])("%s, a table: the full width", (c) => expect(widthOf(c)).toBe(""));
  it("the category table sets no width of its own", () => {
    expect(read("components/settings/ExpenseCategoryManager.tsx")).not.toContain("max-w-3xl");
  });
});
