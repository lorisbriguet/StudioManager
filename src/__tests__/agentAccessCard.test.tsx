import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AgentAccessCard } from "../components/settings/AgentAccessCard";
import { useOrgStore } from "../stores/org-store";
import { useAppStore } from "../stores/app-store";
import { setInvokeHandler, invokedCommands, clearInvokedCommands } from "../__mocks__/tauri-api";

const listeners: Array<() => void> = [];
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_n: string, cb: () => void) => {
    listeners.push(cb);
    return () => {};
  }),
}));

const reg = { version: 1, activeId: "o1", organisations: [
  { id: "o1", name: "Studio", createdAt: "", prefs: null },
  { id: "o2", name: "Label", createdAt: "", prefs: null },
] };

let state: { enabled: boolean; allowMoney: boolean; orgs: Record<string, boolean> };
let desktopInstalled = true;
let installError: string | null = null;
let log: { at: string; org: string; tool: string; summary: string }[] = [];
const clipboard = { writeText: vi.fn(async () => {}) };

beforeEach(() => {
  clearInvokedCommands();
  listeners.length = 0;
  clipboard.writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  state = { enabled: false, allowMoney: false, orgs: {} };
  desktopInstalled = true;
  installError = null;
  log = [];
  useAppStore.setState({ language: "EN" });
  useOrgStore.getState().applyRegistry(reg);
  setInvokeHandler((cmd, args) => {
    if (cmd === "get_agent_access") {
      return { ...state, mcpPath: "/x/studiomanager-mcp", claudeDesktopInstalled: desktopInstalled, claudeCodeCommand: "claude mcp add studiomanager -- /x/studiomanager-mcp", genericConfig: '{"mcpServers":{}}' };
    }
    if (cmd === "set_agent_access") { state = { enabled: args.enabled as boolean, allowMoney: args.allowMoney as boolean, orgs: args.orgs as Record<string, boolean> }; return null; }
    if (cmd === "preview_claude_desktop") return '{"preview":true}';
    if (cmd === "install_claude_desktop") { if (installError) throw installError; return ""; }
    if (cmd === "recent_agent_changes") return log;
    return null;
  });
});
afterEach(() => { setInvokeHandler(null); cleanup(); });

function renderCard() {
  const qc = new QueryClient();
  return render(<QueryClientProvider client={qc}><AgentAccessCard /></QueryClientProvider>);
}
const cmds = (n: string) => invokedCommands.filter((c) => c.cmd === n);
const last = <T,>(a: T[]) => a[a.length - 1];

describe("AgentAccessCard", () => {
  it("renders off by default and hides the rest", async () => {
    renderCard();
    const sw = await screen.findByRole("switch", { name: "Allow AI agents to use StudioManager" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText("Studio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy command" })).toBeNull();
  });

  it("turning on saves immediately and shows organisations", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("switch", { name: "Allow AI agents to use StudioManager" }));
    // First time on: the active organisation (o1) is ticked, the others stay closed.
    await waitFor(() => expect(last(cmds("set_agent_access"))?.args).toEqual({ enabled: true, allowMoney: false, orgs: { o1: true } }));
    expect(((await screen.findByLabelText("Studio")) as HTMLInputElement).checked).toBe(true);
    // No entry: closed to agents, so unticked.
    expect((screen.getByLabelText("Label") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByLabelText("Label"));
    await waitFor(() => expect(last(cmds("set_agent_access"))?.args.orgs).toEqual({ o1: true, o2: true }));
  });

  it("switching on again keeps an active organisation the owner unticked", async () => {
    state = { enabled: false, allowMoney: false, orgs: { o1: false } };
    renderCard();
    fireEvent.click(await screen.findByRole("switch", { name: "Allow AI agents to use StudioManager" }));
    await waitFor(() => expect(last(cmds("set_agent_access"))?.args).toEqual({ enabled: true, allowMoney: false, orgs: { o1: false } }));
    expect(((await screen.findByLabelText("Studio")) as HTMLInputElement).checked).toBe(false);
  });

  it("a new organisation shows unticked and a later toggle keeps it withheld", async () => {
    state = { enabled: true, allowMoney: false, orgs: { o1: true, o2: true } };
    renderCard();
    expect(await screen.findByLabelText("Studio")).toBeTruthy();
    // The app creates o3 and withholds it while the card is open.
    state = { ...state, orgs: { ...state.orgs, o3: false } };
    act(() => {
      useOrgStore.getState().applyRegistry({ ...reg, organisations: [...reg.organisations, { id: "o3", name: "Annexe", createdAt: "", prefs: null }] });
    });
    const annexe = (await screen.findByLabelText("Annexe")) as HTMLInputElement;
    await waitFor(() => expect(cmds("get_agent_access").length).toBe(2));
    expect(annexe.checked).toBe(false);
    fireEvent.click(screen.getByLabelText("Label"));
    await waitFor(() => expect(last(cmds("set_agent_access"))?.args.orgs).toEqual({ o1: true, o2: false, o3: false }));
  });

  it("reverts and shows the error when saving fails", async () => {
    setInvokeHandler((cmd) => {
      if (cmd === "get_agent_access") return { enabled: false, allowMoney: false, orgs: {}, mcpPath: "", claudeDesktopInstalled: false, claudeCodeCommand: "", genericConfig: "" };
      if (cmd === "set_agent_access") throw "disk full";
      if (cmd === "recent_agent_changes") return [];
      return null;
    });
    renderCard();
    const sw = await screen.findByRole("switch", { name: "Allow AI agents to use StudioManager" });
    fireEvent.click(sw);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't save agent access");
    expect(alert).not.toHaveTextContent("disk full");
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("a stale failed save does not revert a newer one", async () => {
    let rejectFirst: (e: string) => void = () => {};
    let calls = 0;
    setInvokeHandler((cmd) => {
      if (cmd === "get_agent_access") return { enabled: false, allowMoney: false, orgs: {}, mcpPath: "", claudeDesktopInstalled: false, claudeCodeCommand: "", genericConfig: "" };
      if (cmd === "set_agent_access") {
        calls += 1;
        if (calls === 1) return new Promise((_, rej) => { rejectFirst = rej; });
        return null;
      }
      if (cmd === "recent_agent_changes") return [];
      return null;
    });
    renderCard();
    fireEvent.click(await screen.findByRole("switch", { name: "Allow AI agents to use StudioManager" }));
    fireEvent.click(await screen.findByLabelText("Label"));
    await waitFor(() => expect(calls).toBe(2));
    rejectFirst("late failure");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByLabelText("Label")).toBeTruthy();
    // The newer save ticked it (no entry starts unticked) and stays ticked.
    expect((screen.getByLabelText("Label") as HTMLInputElement).checked).toBe(true);
  });

  it("Copied clears after a while and copy errors show beside the row", async () => {
    state.enabled = true;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderCard();
      fireEvent.click(await screen.findByRole("button", { name: "Copy command" }));
      expect(await screen.findByText("Copied")).toBeTruthy();
      await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
      expect(screen.queryByText("Copied")).toBeNull();
      clipboard.writeText.mockRejectedValueOnce(new Error("denied"));
      fireEvent.click(screen.getByRole("button", { name: "Copy config" }));
      const err = await screen.findByText("Couldn't copy");
      expect(err.closest("li, div")?.textContent).toContain("Copy config");
    } finally {
      vi.useRealTimers();
    }
  });

  it("Claude Desktop: preview first, install only after confirm", async () => {
    state.enabled = true;
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Add…" }));
    expect(await screen.findByText(/"preview":true/)).toBeTruthy();
    expect(cmds("install_claude_desktop")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(cmds("install_claude_desktop")[0].args).toEqual({ expected: '{"preview":true}' }));
    expect(await screen.findByText("Added to Claude Desktop. Restart it to load StudioManager.")).toBeTruthy();
  });

  it("shows an install error inline", async () => {
    state.enabled = true;
    installError = "Claude Desktop's settings changed; review again.";
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Add…" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't add StudioManager to Claude Desktop");
    expect(screen.getByRole("button", { name: "Add…" })).toBeTruthy();
  });

  it("hides Claude Desktop row when not installed", async () => {
    state.enabled = true;
    desktopInstalled = false;
    renderCard();
    await screen.findByRole("button", { name: "Copy command" });
    expect(screen.queryByRole("button", { name: "Add…" })).toBeNull();
  });

  it("copy buttons put the exact strings on the clipboard", async () => {
    state.enabled = true;
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Copy command" }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith("claude mcp add studiomanager -- /x/studiomanager-mcp"));
    fireEvent.click(screen.getByRole("button", { name: "Copy config" }));
    await waitFor(() => expect(clipboard.writeText).toHaveBeenCalledWith('{"mcpServers":{}}'));
    expect((await screen.findAllByText("Copied")).length).toBeGreaterThan(0);
  });

  it("lists recent changes with org name, empty state, and refreshes on db-changed", async () => {
    state.enabled = true;
    renderCard();
    expect(await screen.findByText("No changes by an agent yet")).toBeTruthy();
    log = [{ at: "2026-10-27T10:00:00Z", org: "o2", tool: "add_task", summary: "Added task Foo" }];
    listeners.forEach((l) => l());
    expect(await screen.findByText("Added task Foo")).toBeTruthy();
    expect(screen.getAllByText("Label").length).toBeGreaterThan(0);
  });
});
