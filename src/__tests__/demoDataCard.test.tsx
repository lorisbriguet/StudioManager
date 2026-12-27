import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { pickOption } from "./fixtures/dropdown";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DemoDataCard } from "../components/settings/DemoDataCard";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { setInvokeHandler } from "../__mocks__/tauri-api";
import { notify } from "../lib/notify";
import { ConfirmHost } from "../components/ui";

const seedPersona = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {});
vi.mock("../db/seeds/personas", async (orig) => ({ ...(await orig<object>()), seedPersona: (...a: unknown[]) => seedPersona(...a) }));

vi.mock("../lib/notify", async (orig) => ({
  ...(await orig<typeof import("../lib/notify")>()),
  ...(await import("../__mocks__/notify")).notifyMockModule(),
}));

const reg = { version: 1, activeId: "o2", organisations: [
  { id: "o1", name: "Atelier", createdAt: "", prefs: null },
  { id: "o2", name: "Aurore", createdAt: "", prefs: null },
] };

function renderCard() {
  const qc = new QueryClient();
  return render(<QueryClientProvider client={qc}><MemoryRouter><DemoDataCard /><ConfirmHost /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  seedPersona.mockClear();
  useAppStore.setState({ language: "EN", testMode: false, presentationMode: false, showIncome: false, showTasksPage: false });
  useOrgStore.getState().applyRegistry(reg);
  setInvokeHandler(() => reg);
});
afterEach(() => { setInvokeHandler(null); cleanup(); });

describe("DemoDataCard", () => {
  it("is disabled while test mode is on", async () => {
    useAppStore.setState({ testMode: true });
    renderCard();
    const button = screen.getByRole("button", { name: /load into this organisation/i });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.mouseEnter(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/exit test mode/i);
  });

  it("is disabled while presentation mode is on", async () => {
    useAppStore.setState({ presentationMode: true });
    renderCard();
    const button = screen.getByRole("button", { name: /load into this organisation/i });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.mouseEnter(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/exit presentation mode/i);
  });

  it("does nothing when the confirmation is declined", async () => {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: /load into this organisation/i }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Aurore");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(seedPersona).not.toHaveBeenCalled();
  });

  it("loads the chosen persona with its configuration and applies its preferences", async () => {
    renderCard();
    pickOption(screen.getByRole("combobox"), "Music project");
    fireEvent.click(screen.getByRole("button", { name: /load into this organisation/i }));
    fireEvent.click(await screen.findByRole("button", { name: /replace data/i }));
    await waitFor(() => expect(seedPersona).toHaveBeenCalledTimes(1));
    expect(seedPersona.mock.calls[0][1]).toBe("music");
    expect(seedPersona.mock.calls[0][2]).toEqual({ withConfig: true });
    await waitFor(() => expect(useAppStore.getState().showIncome).toBe(true));
    expect(useAppStore.getState().showTasksPage).toBe(true);
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith(expect.stringContaining("Aurore")));
  });

  it("drops the cached pages when the load fails part way", async () => {
    seedPersona.mockRejectedValueOnce(new Error("UNIQUE constraint failed: quotes.reference"));
    const qc = new QueryClient();
    qc.setQueryData(["invoices"], []);
    render(<QueryClientProvider client={qc}><MemoryRouter><DemoDataCard /><ConfirmHost /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: /load into this organisation/i }));
    fireEvent.click(await screen.findByRole("button", { name: /replace data/i }));
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    expect(qc.getQueryData(["invoices"])).toBeUndefined();
  });
});
