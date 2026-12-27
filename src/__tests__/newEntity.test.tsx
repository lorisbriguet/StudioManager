import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { useState } from "react";
import { newEntityFor, requestNewItem, takeNewItemRequest } from "../lib/newEntity";
import { useNewItem } from "../hooks/useNewItem";
import { GlobalShortcuts } from "../components/GlobalShortcuts";
import { CommandPalette } from "../components/CommandPalette";
import { useAppStore } from "../stores/app-store";

// U2: Cmd+N and the palette's New actions share one map (lib/newEntity.ts).

vi.mock("../db/hooks/useClients", () => ({ useClients: () => ({ data: [] }) }));
vi.mock("../db/hooks/useProjects", () => ({ useProjects: () => ({ data: [] }) }));
vi.mock("../db/hooks/useInvoices", () => ({ useInvoices: () => ({ data: [] }) }));
vi.mock("../db/hooks/useUpkeep", () => ({
  useMachines: () => ({ data: [{ id: 9, name: "Large format printer", maker: "Acme", model: "P900" }] }),
}));

/** A list page that opens its form on a new-item request. */
function FormPage({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  useNewItem(path, () => setOpen(true));
  return <div data-testid={open ? "form-open" : "form-closed"} />;
}

beforeEach(() => useAppStore.setState({ newTask: null, commandPaletteOpen: false }));
afterEach(cleanup);

describe("newEntityFor", () => {
  it("maps every list page to its new item", () => {
    expect(newEntityFor("/invoices")).toEqual({ kind: "route", to: "/invoices/new" });
    expect(newEntityFor("/quotes")).toEqual({ kind: "route", to: "/quotes/new" });
    for (const p of ["/clients", "/projects", "/expenses", "/income", "/wiki", "/resources"]) {
      expect(newEntityFor(p)).toEqual({ kind: "form", path: p });
    }
    expect(newEntityFor("/tasks")).toEqual({ kind: "task", projectId: null });
    expect(newEntityFor("/projects/12")).toEqual({ kind: "task", projectId: 12 });
    expect(newEntityFor("/clients/")).toEqual({ kind: "form", path: "/clients" });
  });

  it("has nothing for pages without a new item", () => {
    expect(newEntityFor("/")).toBeNull();
    expect(newEntityFor("/upkeep")).toBeNull();
    expect(newEntityFor("/invoices/3/edit")).toBeNull();
  });
});

describe("useNewItem", () => {
  it("opens a page's form requested before the page mounted", () => {
    requestNewItem("/clients");
    render(<FormPage path="/clients" />);
    expect(screen.getByTestId("form-open")).toBeInTheDocument();
  });

  it("ignores a request for another page", () => {
    render(<FormPage path="/clients" />);
    requestNewItem("/projects");
    expect(screen.getByTestId("form-closed")).toBeInTheDocument();
    expect(takeNewItemRequest("/projects")).toBe(true);
  });
});

describe("Cmd+N", () => {
  function renderAt(path: string) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <GlobalShortcuts />
        <Routes>
          <Route path="/clients" element={<FormPage path="/clients" />} />
          <Route path="/tasks" element={<div />} />
          <Route path="/projects/:id" element={<div />} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.keyDown(window, { key: "n", metaKey: true });
  }

  it("opens the form on the clients page", () => {
    renderAt("/clients");
    expect(screen.getByTestId("form-open")).toBeInTheDocument();
  });

  it("opens New task without a project on the tasks page", () => {
    renderAt("/tasks");
    expect(useAppStore.getState().newTask).toEqual({ projectId: null });
  });

  it("opens New task with the project preselected on a project page", () => {
    renderAt("/projects/7");
    expect(useAppStore.getState().newTask).toEqual({ projectId: 7 });
  });
});

describe("Palette New actions", () => {
  function renderPalette(path: string) {
    useAppStore.setState({ commandPaletteOpen: true });
    render(
      <MemoryRouter initialEntries={[path]}>
        <CommandPalette />
        <Routes>
          <Route path="/" element={<div />} />
          <Route path="/clients" element={<FormPage path="/clients" />} />
          <Route path="/upkeep/machines/:id" element={<div data-testid="machine" />} />
          <Route path="/invoices/new" element={<div data-testid="new-invoice" />} />
          <Route path="/projects/:id" element={<div />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("New client goes to Clients and opens its form", async () => {
    renderPalette("/");
    fireEvent.click(screen.getByText("New Client"));
    await waitFor(() => expect(screen.getByTestId("form-open")).toBeInTheDocument());
  });

  it("New invoice opens the invoice form", async () => {
    renderPalette("/");
    fireEvent.click(screen.getByText("New Invoice"));
    await waitFor(() => expect(screen.getByTestId("new-invoice")).toBeInTheDocument());
  });

  it("New task opens the task form, with the current project preselected", () => {
    renderPalette("/projects/4");
    fireEvent.click(screen.getByText("New Task"));
    expect(useAppStore.getState().newTask).toEqual({ projectId: 4 });
  });

  it("lists New task, quote, income and article", () => {
    renderPalette("/");
    for (const label of ["New Task", "New Quote", "New Income", "New Article"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("finds a machine and opens its page", async () => {
    renderPalette("/");
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: "large format" } });
    fireEvent.click(await screen.findByText("Large format printer"));
    await waitFor(() => expect(screen.getByTestId("machine")).toBeInTheDocument());
  });

  it("opens with an empty search after it was closed with a query in it", async () => {
    renderPalette("/");
    const input = () => screen.getByPlaceholderText(/search/i) as HTMLInputElement;
    fireEvent.change(input(), { target: { value: "zzz" } });
    act(() => useAppStore.getState().closeCommandPalette());
    await waitFor(() => expect(screen.queryByPlaceholderText(/search/i)).toBeNull());
    act(() => useAppStore.setState({ commandPaletteOpen: true }));
    expect(input().value).toBe("");
  });

  it("names its keys in the app's language", () => {
    useAppStore.setState({ language: "FR" });
    renderPalette("/");
    expect(screen.queryByText("select")).toBeNull();
    expect(screen.getByText("ouvrir")).toBeInTheDocument();
    useAppStore.setState({ language: "EN" });
  });
});
