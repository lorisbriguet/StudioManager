import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { ResourcesPage } from "../pages/ResourcesPage";
import { AgentDetail } from "../components/agents/AgentDetail";
import { RoutinesCard } from "../components/settings/RoutinesCard";
import { GlobalShortcuts } from "../components/GlobalShortcuts";
import { ConfirmHost } from "../components/ui/ConfirmDialog";
import { useAppStore } from "../stores/app-store";
import { getDb } from "../db";
import { setSelectHandler } from "../__mocks__/tauri-sql";
import { setInvokeHandler } from "../__mocks__/tauri-api";
import type { Agent } from "../lib/agents";

// A question that deletes something says what goes with it, or how to get it back.

const show = (ui: React.ReactElement, path = "/") =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>{ui}<ConfirmHost /></MemoryRouter>
    </QueryClientProvider>
  );

const agent: Agent = {
  sessionId: "s1", shortId: "abcd1234", pid: null, name: "fix-login", cwd: "/work/proj", kind: "background",
  status: "busy", state: null, waitingFor: null, startedAt: 0, group: "working", quiet: null, project: null,
  model: "sonnet", modelLabel: null,
} as Agent;

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
  setSelectHandler((sql) => (/FROM resources\b/.test(sql) ? [{ id: 1, name: "Type foundry", url: "example.com", price: "free" }] : []));
});
afterEach(async () => {
  // Answer the open question, or it is still there in the next test.
  const dialog = screen.queryByRole("dialog");
  if (dialog) await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" })); });
  setSelectHandler(null);
  cleanup();
});

describe("confirmations say what happens", () => {
  it("deleting selected resources can be undone", async () => {
    show(<ResourcesPage />);
    const row = (await screen.findByText("Type foundry")).closest("tr")!;
    fireEvent.click(row.querySelector('input[type="checkbox"], [role="checkbox"]')!);
    // The selection bar's Delete, not the row's.
    const bar = (await screen.findByText(/1 selected/)).parentElement!;
    fireEvent.click(within(bar).getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("dialog", { name: "Delete 1 resource?" })).toHaveTextContent("Undo brings the selection back.");
  });

  it("deleting an agent can't be undone", async () => {
    setInvokeHandler((cmd) => (cmd === "agents_conversation" ? [] : null));
    show(<AgentDetail agent={agent} onOpenTerminal={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByRole("dialog", { name: /Delete this agent/ })).toHaveTextContent("This can't be undone");
  });

  it("stopping an agent keeps its conversation", async () => {
    setInvokeHandler((cmd) => (cmd === "agents_conversation" ? [] : null));
    show(<AgentDetail agent={agent} onOpenTerminal={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("dialog", { name: "Stop this agent?" })).toHaveTextContent("Its conversation stays");
  });

  it("deleting a routine section names its links and can't be undone", async () => {
    setInvokeHandler((cmd) => (cmd === "routines_get" ? { sections: [{ id: "s", name: "Morning", links: [] }], routines: [] } : null));
    show(<RoutinesCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete Morning" }));
    expect(await screen.findByRole("dialog", { name: /Morning/ })).toHaveTextContent("Its links go too");
  });
});

describe("Cmd+N on Resources", () => {
  it("opens the new resource form", async () => {
    show(<><GlobalShortcuts /><ResourcesPage /></>, "/resources");
    await screen.findByText("Type foundry");
    fireEvent.keyDown(window, { key: "n", metaKey: true });
    expect(await screen.findByRole("dialog", { name: /resource/i })).toBeInTheDocument();
  });
});
