import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Sidebar } from "../components/layout/Sidebar";
import { TabBar } from "../components/layout/TabBar";
import { useOpenTab } from "../hooks/useOpenTab";
import { useTabSync } from "../hooks/useTabSync";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { useTabStore } from "../stores/tab-store";

vi.mock("../db/hooks/useNotifications", () => ({ useUnreadNotificationCount: () => ({ data: 0 }) }));
vi.mock("../db/hooks/useUpkeep", () => ({ useUpkeepOverview: () => ({ overdueCount: 0 }) }));
vi.mock("../db/hooks/useNeedsYou", () => ({ useNeedsYouCount: () => 0 }));
vi.mock("../db/hooks/usePaperlessInbox", () => ({ usePaperlessInbox: () => ({ items: [] }) }));

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}
const path = () => screen.getByTestId("path").textContent;

function App({ children }: { children?: React.ReactNode }) {
  useTabSync();
  return <>{children}<Where /></>;
}

const renderAt = (at: string, children: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[at]}><App>{children}</App></MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => {
  localStorage.clear();
  useOrgStore.setState({ activeId: "t1" });
  useAppStore.setState({ language: "EN", sidebarCollapsed: false, showTasksPage: true, agentsEnabled: false });
  useTabStore.setState({ tabs: [{ id: "a", path: "/", label: "", pinned: false }], activeTabId: "a", closedTabs: [] });
});
afterEach(cleanup);

describe("open in new tab", () => {
  function Opener() {
    const openTab = useOpenTab();
    return <button onClick={() => void openTab("/clients/C-001", "Atelier Exemple")}>open</button>;
  }

  it("shows the item, in a tab with its name", async () => {
    renderAt("/clients", <><TabBar /><Opener /></>);
    fireEvent.click(screen.getByText("open"));
    await waitFor(() => expect(path()).toBe("/clients/C-001"));
    expect(screen.getByRole("button", { name: "Atelier Exemple" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Clients" })).toBeInTheDocument();
  });

  it("a middle click on a sidebar link shows that page", async () => {
    renderAt("/clients", <Sidebar />);
    fireEvent(screen.getByRole("link", { name: "Expenses" }), new MouseEvent("auxclick", { bubbles: true, button: 1 }));
    await waitFor(() => expect(path()).toBe("/expenses"));
    expect(useTabStore.getState().tabs).toHaveLength(2);
  });
});

describe("tab titles", () => {
  const seed = (...paths: string[]) =>
    useTabStore.setState({ tabs: paths.map((p, i) => ({ id: `t${i}`, path: p, label: "", pinned: false })), activeTabId: "t0" });

  it("are the pages' titles, in the app's language", () => {
    useAppStore.setState({ language: "FR" });
    seed("/upkeep", "/invoices/new", "/", "/network");
    renderAt("/upkeep", <TabBar />);
    for (const name of ["Entretien", "Nouvelle facture", "Tableau de bord", "Réseau"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("a page's own name replaces the section's, and changes with it", () => {
    seed("/projects/4");
    useTabStore.getState().updateActiveTab("/projects/4", "Brochure");
    expect(useTabStore.getState().tabs[0].label).toBe("Brochure");
    useTabStore.getState().updateActiveTab("/projects/4", "Brochure 2027");
    expect(useTabStore.getState().tabs[0].label).toBe("Brochure 2027");
  });

  it("route names saved by earlier versions are dropped, names of records kept", () => {
    const old = [["/upkeep/machines/3", "upkeep #machines"], ["/invoices/new", "Invoices (new)"], ["/", "Dashboard"], ["/clients/C-1", "Atelier Exemple"]];
    localStorage.setItem("open-tabs:t1", JSON.stringify({ activeTabId: "0", tabs: old.map(([p, label], i) => ({ id: String(i), path: p, label, pinned: false })) }));
    useTabStore.getState().reloadForOrg();
    expect(useTabStore.getState().tabs.map((t) => t.label)).toEqual(["", "", "", "Atelier Exemple"]);
  });
});

describe("arrow keys and the sidebar", () => {
  it("don't leave the page while the sidebar has no focus", async () => {
    renderAt("/projects", <><Sidebar /><h1 tabIndex={-1}>Project</h1></>);
    fireEvent.keyDown(screen.getByRole("heading"), { key: "ArrowDown" });
    fireEvent.keyDown(document.body, { key: "ArrowUp" });
    await Promise.resolve();
    expect(path()).toBe("/projects");
  });

  it("move through the pages from a focused sidebar link, and take the focus along", async () => {
    renderAt("/clients", <Sidebar />);
    const clients = screen.getByRole("link", { name: "Clients" });
    clients.focus();
    fireEvent.keyDown(clients, { key: "ArrowDown" });
    await waitFor(() => expect(path()).toBe("/projects"));
    const projects = screen.getByRole("link", { name: "Projects" });
    expect(document.activeElement).toBe(projects);
    fireEvent.keyDown(projects, { key: "ArrowUp" });
    await waitFor(() => expect(path()).toBe("/clients"));
  });

  it("Left in Settings gives the sidebar the focus; Right gives it back", async () => {
    renderAt("/settings", <Sidebar />);
    fireEvent(window, new CustomEvent("sidebar-focus"));
    const settings = screen.getByRole("link", { name: "Settings" });
    expect(document.activeElement).toBe(settings);
    fireEvent.keyDown(settings, { key: "ArrowRight" });
    await waitFor(() => expect(document.activeElement).toBe(document.body));
  });
});
