import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "../components/ui/Toaster";
import { UpkeepPage } from "../pages/UpkeepPage";
import { useSnoozeUpkeep } from "../db/hooks/useUpkeep";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { getDb } from "../db";
import type { Organisation } from "../lib/orgs";

const org = (id: string, name: string, prefs: object = {}) => ({ id, name, prefs }) as unknown as Organisation;
const wrap = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
});
afterEach(() => {
  useOrgStore.setState({ organisations: [], activeId: undefined });
  cleanup();
});

describe("machines shared by another organisation", () => {
  it("says whose they are", () => {
    useOrgStore.setState({ organisations: [org("a", "Print Studio"), org("b", "Side Projects", { equipmentFrom: "a" })], activeId: "b" });
    wrap(<UpkeepPage />);
    expect(screen.getByText("Machines and consumables belong to Print Studio")).toBeInTheDocument();
  });

  it("says nothing in the organisation that owns them", () => {
    useOrgStore.setState({ organisations: [org("a", "Print Studio")], activeId: "a" });
    wrap(<UpkeepPage />);
    expect(screen.queryByText(/belong to/)).toBeNull();
  });
});

describe("snoozing an upkeep item", () => {
  it("says until when", async () => {
    function Snooze() {
      const snooze = useSnoozeUpkeep();
      return <button onClick={() => snooze.mutate({ id: 7, days: 3, from: "2026-10-28" })}>go</button>;
    }
    wrap(<><Snooze /><Toaster /></>);
    fireEvent.click(screen.getByText("go"));
    await waitFor(() => expect(screen.getByText(/Snoozed until/)).toHaveTextContent("31.10.2026"));
  });
});
