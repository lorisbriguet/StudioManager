import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { AgentsCard } from "../components/settings/AgentsCard";
import { ConfirmHost } from "../components/ui";
import { useAppStore } from "../stores/app-store";
import { uiLabels } from "../i18n/ui";
import { setInvokeHandler, invokedCommands, clearInvokedCommands } from "../__mocks__/tauri-api";

let hotkeyError: string | null = null;
let info: { enabled: boolean; claudePath: string | null; menuBar: boolean; limitAlerts: boolean; briefing?: boolean; watcher?: boolean; workerCap?: number; dev?: boolean };
let folderTrusted = false;
const BRIEFING = "/data/briefing";
const LEAD = "/data/lead";
let status: unknown = null;

beforeEach(() => {
  hotkeyError = null;
  folderTrusted = false;
  status = null;
  clearInvokedCommands();
  useAppStore.setState({ language: "EN", agentsEnabled: false });
  setInvokeHandler((cmd, args) => {
    if (cmd === "agents_get_settings") return info;
    if (cmd === "agents_set_enabled") {
      info = { ...info, enabled: args.enabled as boolean };
      return info;
    }
    if (cmd === "capture_hotkey_status") return hotkeyError;
    if (cmd === "briefing_status") return status;
    if (cmd === "agents_briefing_folder") return BRIEFING;
    if (cmd === "agents_lead_folder") return LEAD;
    if (cmd === "agents_folder_trusted") return folderTrusted;
    if (cmd === "agents_trust_folder") return args.folder;
    if (cmd === "agents_set_briefing") {
      info = { ...info, briefing: args.on as boolean };
      return info;
    }
    if (cmd === "agents_set_watcher") {
      info = { ...info, watcher: args.on as boolean, workerCap: args.cap as number };
      return info;
    }
    if (cmd === "agents_set_menu_bar") {
      info = { ...info, menuBar: args.on as boolean };
      return info;
    }
    return null;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  setInvokeHandler(null);
});

describe("AgentsCard", () => {
  it("disables the switch and says claude is missing", async () => {
    info = { enabled: false, claudePath: null, menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText(/Claude was not found/i);
    expect(screen.getByRole("switch", { name: "Show the Agents page" })).toBeDisabled();
  });

  it("demo build: the usual off state, not a missing claude", async () => {
    vi.stubEnv("VITE_DEMO_BUILD", "1");
    info = { enabled: false, claudePath: null, menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("Not available in the demo.");
    expect(screen.queryByText(/Claude was not found/i)).toBeNull();
    expect(screen.getByRole("switch", { name: "Show the Agents page" })).toBeDisabled();
    expect(screen.getByRole("switch", { name: "Show the Agents page" })).not.toBeChecked();
    // Rerun 6: it showed on (pale) while every other Agents switch was off.
    expect(screen.getByRole("switch", { name: "Usage limit alerts" })).not.toBeChecked();
  });

  it.each([
    ["Agents is off", false, false],
    ["the menu bar is off", true, false],
  ])("draws the limit alerts off while %s, whatever was saved", async (_when, enabled, menuBar) => {
    info = { enabled, claudePath: "/bin/claude", menuBar, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/bin/claude");
    expect(screen.getByRole("switch", { name: "Usage limit alerts" })).not.toBeChecked();
  });

  it("draws the saved limit alerts once they apply", async () => {
    info = { enabled: true, claudePath: "/bin/claude", menuBar: true, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/bin/claude");
    expect(screen.getByRole("switch", { name: "Usage limit alerts" })).toBeChecked();
  });

  it("lets the user switch off when enabled but claude is gone", async () => {
    info = { enabled: true, claudePath: null, menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText(/Claude was not found/i);
    const sw = screen.getByRole("switch", { name: "Show the Agents page" });
    expect(sw).not.toBeDisabled();
    fireEvent.click(sw);
    await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_enabled")?.args).toEqual({ enabled: false }));
  });

  it("shows the path and toggling enables agents", async () => {
    info = { enabled: false, claudePath: "/usr/local/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/usr/local/bin/claude");
    const sw = screen.getByRole("switch", { name: "Show the Agents page" });
    await waitFor(() => expect(sw).not.toBeDisabled());
    fireEvent.click(sw);
    await waitFor(() => expect(useAppStore.getState().agentsEnabled).toBe(true));
    expect(invokedCommands.find((c) => c.cmd === "agents_set_enabled")?.args).toEqual({ enabled: true });
    expect(screen.getByText(/once you have opened Claude in it and trusted it/i)).toBeTruthy();
  });

  it("keeps the menu bar toggle disabled while Agents is off", async () => {
    info = { enabled: false, claudePath: "/usr/local/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/usr/local/bin/claude");
    expect(screen.getByRole("switch", { name: "Show in menu bar" })).toBeDisabled();
  });

  it("toggling the menu bar calls agents_set_menu_bar", async () => {
    info = { enabled: true, claudePath: "/usr/local/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/usr/local/bin/claude");
    const sw = screen.getByRole("switch", { name: "Show in menu bar" });
    expect(sw).not.toBeDisabled();
    fireEvent.click(sw);
    await waitFor(() =>
      expect(invokedCommands.find((c) => c.cmd === "agents_set_menu_bar")?.args).toEqual({ on: true }),
    );
  });

  it("shows the capture shortcut while Agents is on", async () => {
    info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("Capture shortcut: Control-Option-Space");
    expect(screen.queryByText(/is used by another app/)).toBeNull();
  });

  it("says the shortcut is taken when registration failed", async () => {
    hotkeyError = "already registered";
    info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    const alert = await screen.findByText(/Control-Option-Space is used by another app or by macOS/);
    expect(alert).toHaveTextContent("already registered");
    expect(screen.queryByText("Capture shortcut: Control-Option-Space")).toBeNull();
  });

  it("says nothing about the shortcut while Agents is off", async () => {
    info = { enabled: false, claudePath: "/bin/claude", menuBar: false, limitAlerts: true };
    render(<AgentsCard />);
    await screen.findByText("/bin/claude");
    expect(screen.queryByText(/Capture shortcut/)).toBeNull();
  });

  describe("brief session switch", () => {
    const SWITCH = "Brief new captures with an agent";
    const cmds = () => invokedCommands.map((c) => c.cmd);
    const renderCard = () =>
      render(
        <>
          <AgentsCard />
          <ConfirmHost />
        </>,
      );

    it("is off by default and disabled while Agents is off", async () => {
      info = { enabled: false, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: false };
      renderCard();
      await screen.findByText("/bin/claude");
      const sw = screen.getByRole("switch", { name: SWITCH });
      expect(sw).not.toBeChecked();
      expect(sw).toBeDisabled();
    });

    it("asks to trust an untrusted folder; declining changes nothing", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: false };
      renderCard();
      await screen.findByText("/bin/claude");
      const sw = screen.getByRole("switch", { name: SWITCH });
      await waitFor(() => expect(sw).not.toBeDisabled());
      fireEvent.click(sw);
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(cmds()).toContain("agents_folder_trusted"));
      expect(cmds()).not.toContain("agents_trust_folder");
      expect(cmds()).not.toContain("agents_set_briefing");
      expect(sw).not.toBeChecked();
    });

    it("trusts the folder, then switches on", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: false };
      renderCard();
      await screen.findByText("/bin/claude");
      const sw = screen.getByRole("switch", { name: SWITCH });
      await waitFor(() => expect(sw).not.toBeDisabled());
      fireEvent.click(sw);
      fireEvent.click(await screen.findByRole("button", { name: "Trust and start" }));
      await waitFor(() => expect(cmds()).toContain("agents_set_briefing"));
      expect(invokedCommands.find((c) => c.cmd === "agents_trust_folder")?.args).toEqual({ folder: BRIEFING });
      expect(cmds().indexOf("agents_trust_folder")).toBeLessThan(cmds().indexOf("agents_set_briefing"));
      expect(invokedCommands.find((c) => c.cmd === "agents_set_briefing")?.args).toEqual({ on: true });
    });

    it("does not ask again when the folder is already trusted", async () => {
      folderTrusted = true;
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: false };
      renderCard();
      await screen.findByText("/bin/claude");
      const sw = screen.getByRole("switch", { name: SWITCH });
      await waitFor(() => expect(sw).not.toBeDisabled());
      fireEvent.click(sw);
      await waitFor(() => expect(cmds()).toContain("agents_set_briefing"));
      expect(cmds()).not.toContain("agents_trust_folder");
    });

    it("shows the next slot, the pause reason and the last failure", async () => {
      status = {
        paused: "too_soon",
        percent: null,
        nextAt: Date.now() + 9 * 60_000 - 1000,
        running: false,
        last: { finished_at: 1, ok: false, message: "1 capture was not filed" },
      };
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: true };
      renderCard();
      await screen.findByText("Next brief session in 9 min");
      expect(screen.getByText("Last brief session failed: 1 capture was not filed")).toBeInTheDocument();
    });

    it.each([
      [{ reason: "five_hour", percent: 84.4 }, "Paused: the 5-hour window is at 84%"],
      [{ reason: "ahead_of_week", percent: 60.4, line: 42.5 }, "Paused: ahead of the week's pace (60% used, line at 43%)"],
      [{ reason: "no_data" }, "Paused: no usage reading yet"],
      [{ reason: "stale", minutesOld: 31 }, "Paused: the last usage reading is 31 minutes old"],
    ])("words the budget pause %j", async (extra, text) => {
      status = { paused: "budget", percent: null, line: null, minutesOld: null, nextAt: null, running: false, last: null, ...extra };
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: true };
      renderCard();
      await screen.findByText(text);
    });

    it("asks for no status while the switch is off", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: false };
      renderCard();
      await screen.findByText("/bin/claude");
      expect(invokedCommands.map((c) => c.cmd)).not.toContain("briefing_status");
    });

    it("switching off needs no question", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, briefing: true };
      renderCard();
      await screen.findByText("/bin/claude");
      const sw = screen.getByRole("switch", { name: SWITCH });
      await waitFor(() => expect(sw).toBeChecked());
      fireEvent.click(sw);
      await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_briefing")?.args).toEqual({ on: false }));
      expect(cmds()).not.toContain("agents_briefing_folder");
    });
  });

  describe("watcher", () => {
    const cmds = () => invokedCommands.map((c) => c.cmd);
    const renderCard = () =>
      render(
        <>
          <AgentsCard />
          <ConfirmHost />
        </>,
      );

    it("is disabled while Agents is off", async () => {
      info = { enabled: false, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      render(<AgentsCard />);
      expect(await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" })).toBeDisabled();
    });

    it("asks to trust the lead's folder when switching on; declining writes nothing and leaves the switch off", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      renderCard();
      const sw = await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" });
      fireEvent.click(sw);
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(cmds()).toContain("agents_folder_trusted"));
      expect(cmds()).not.toContain("agents_trust_folder");
      expect(cmds()).not.toContain("agents_set_watcher");
      expect(sw).not.toBeChecked();
    });

    it("trusts the lead's folder, then switches on", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      renderCard();
      fireEvent.click(await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" }));
      fireEvent.click(await screen.findByRole("button", { name: "Trust and start" }));
      await waitFor(() => expect(cmds()).toContain("agents_set_watcher"));
      expect(invokedCommands.find((c) => c.cmd === "agents_trust_folder")?.args).toEqual({ folder: LEAD });
      expect(cmds().indexOf("agents_trust_folder")).toBeLessThan(cmds().indexOf("agents_set_watcher"));
    });

    // Listing every start folder reads folders under Documents: macOS asks about that, and the
    // switch showed nothing until the question was answered.
    it("asks about the lead's folder only, and never lists the start folders", async () => {
      folderTrusted = true;
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      render(<AgentsCard />);
      fireEvent.click(await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" }));
      await waitFor(() => expect(cmds()).toContain("agents_set_watcher"));
      expect(invokedCommands.find((c) => c.cmd === "agents_folder_trusted")?.args).toEqual({ folder: LEAD });
      expect(cmds()).not.toContain("agents_start_folders");
    });

    it("switches on with the cap", async () => {
      folderTrusted = true;
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      render(<AgentsCard />);
      fireEvent.click(await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" }));
      await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_watcher")?.args).toEqual({ on: true, cap: 3 }));
    });

    it("asks about the lead's folder when another cap is saved with the watcher on and the folder untrusted", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: true, workerCap: 3 };
      renderCard();
      const cap = await screen.findByRole("spinbutton", { name: "Workers at once" });
      fireEvent.change(cap, { target: { value: "4" } });
      fireEvent.blur(cap);
      fireEvent.click(await screen.findByRole("button", { name: "Trust and start" }));
      await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_watcher")?.args).toEqual({ on: true, cap: 4 }));
      expect(invokedCommands.find((c) => c.cmd === "agents_trust_folder")?.args).toEqual({ folder: LEAD });
    });

    it("declining the trust question with the watcher already on still saves the cap", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: true, workerCap: 3 };
      renderCard();
      const cap = await screen.findByRole("spinbutton", { name: "Workers at once" });
      fireEvent.change(cap, { target: { value: "2" } });
      fireEvent.blur(cap);
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_watcher")?.args).toEqual({ on: true, cap: 2 }));
      expect(cmds()).not.toContain("agents_trust_folder");
    });

    it("saves another cap on blur, 1 to 5", async () => {
      folderTrusted = true;
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: true, workerCap: 3 };
      render(<AgentsCard />);
      const cap = await screen.findByRole("spinbutton", { name: "Workers at once" });
      fireEvent.change(cap, { target: { value: "9" } });
      fireEvent.blur(cap);
      await waitFor(() => expect(invokedCommands.find((c) => c.cmd === "agents_set_watcher")?.args).toEqual({ on: true, cap: 5 }));
    });

    it("the dev build warns that workers use the real plan", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3, dev: true };
      render(<AgentsCard />);
      await screen.findByText("Dev build: workers use your real Claude plan and the repositories of the projects here");
    });

    it("no warning outside the dev build", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3, dev: false };
      render(<AgentsCard />);
      await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" });
      expect(screen.queryByText(/Dev build/)).toBeNull();
    });

    // Since merging alone (part 3, Task 13) "It never merges anything" was false for a project with that switch on.
    it("says what is merged without the owner, in both languages", async () => {
      info = { enabled: true, claudePath: "/bin/claude", menuBar: false, limitAlerts: true, watcher: false, workerCap: 3 };
      render(<AgentsCard />);
      await screen.findByRole("switch", { name: "Start work on Ready tasks by itself" });
      expect(screen.queryByText(/never merges anything/)).toBeNull();
      await screen.findByText(/Nothing is merged without you, except small changes in a project where you let the lead merge alone\./);
      expect(uiLabels.FR.watcher_desc).not.toMatch(/ne fusionne jamais rien/);
      expect(uiLabels.FR.watcher_desc).toMatch(/Rien n'est fusionné sans vous, sauf les petits changements d'un projet où vous laissez l'agent pilote fusionner seul\./);
    });
  });
});
