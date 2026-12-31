import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { freshRealDb, rawDb } from "./fixtures/realSqlite";
import { CalendarPage } from "../pages/CalendarPage";
import { useAppStore } from "../stores/app-store";
import { queryClient } from "../lib/queryClient";

vi.mock("@tauri-apps/plugin-sql", async () => ({ default: (await import("./fixtures/realSqlite")).RealDatabase }));
vi.mock("@tauri-apps/api/core", async (orig) => ({ ...(await orig<object>()), invoke: (await import("./fixtures/realSqlite")).realInvoke }));
vi.mock("../db/seeds/user-guide", () => ({ seedUserGuide: async () => {} }));

// 5-X3: the calendar opens a project beside it. Going from one project to
// another kept the first one's notes in the field, and leaving the field saved
// them in the second.

const notesOf = (id: number) => (rawDb().prepare("SELECT notes FROM projects WHERE id = ?").get(id) as { notes: string }).notes;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 12, 10) });
  await freshRealDb();
  rawDb().exec("INSERT INTO clients (id, name) VALUES ('C-1', 'Client')");
  const add = rawDb().prepare("INSERT INTO projects (id, client_id, name, status, deadline, notes) VALUES (?, 'C-1', ?, 'active', '2026-11-12', ?)");
  add.run(1, "Alpha", "Notes of Alpha");
  add.run(2, "Beta", "Notes of Beta");
  queryClient.clear();
  localStorage.clear();
  useAppStore.setState({ language: "EN", projectOpenMode: "peek" });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderCalendar() {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CalendarPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** Opens the project from its deadline in the calendar. */
async function open(name: string) {
  const event = (await screen.findAllByText(new RegExp(name))).map((el) => el.closest(".fc-event")).find(Boolean)!;
  // The calendar keeps the mouse press for dragging, so a field being edited keeps the focus.
  expect(fireEvent.mouseDown(event)).toBe(false);
  fireEvent.mouseUp(event);
  fireEvent.click(event);
  await screen.findByRole("heading", { name });
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
}
const notes = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Notes..." });

describe("a project opened beside the calendar", () => {
  it("shows its own notes, and never saves another project's", async () => {
    renderCalendar();
    await open("Alpha");
    expect(notes().value).toBe("Notes of Alpha");
    await open("Beta");
    expect(notes().value).toBe("Notes of Beta");
    await open("Alpha");
    expect.soft(notes().value).toBe("Notes of Alpha");

    fireEvent.focus(notes());
    fireEvent.blur(notes());
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(notesOf(1)).toBe("Notes of Alpha");
    expect(notesOf(2)).toBe("Notes of Beta");
  });

  it("saves the notes being typed in their own project when another one is clicked", async () => {
    renderCalendar();
    await open("Beta");
    await open("Alpha");
    act(() => notes().focus());
    fireEvent.change(notes(), { target: { value: "Notes of Alpha, longer" } });
    await open("Beta");
    expect.soft(notes().value).toBe("Notes of Beta");
    expect.soft(notesOf(1)).toBe("Notes of Alpha, longer");
    expect.soft(notesOf(2)).toBe("Notes of Beta");
    await open("Alpha");
    expect(notes().value).toBe("Notes of Alpha, longer");
  });
});
