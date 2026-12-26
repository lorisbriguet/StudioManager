import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SavedFilterBar } from "../components/shared/SavedFilterBar";
import { useAppStore } from "../stores/app-store";
import { getDb } from "../db";
import { setSelectHandler } from "../__mocks__/tauri-sql";

beforeEach(async () => {
  await getDb();
  useAppStore.setState({ language: "EN" });
  setSelectHandler((sql) =>
    sql.includes("FROM saved_filters")
      ? [{ id: 3, page: "quotes", name: "Acme quotes", filters: JSON.stringify({ search: "acme" }), sort_order: 0, created_at: "" }]
      : []
  );
});

afterEach(() => {
  cleanup();
  setSelectHandler(null);
});

describe("the All chip", () => {
  it("clears the search text with the conditions, and keeps the sort", async () => {
    const onApply = vi.fn();
    const onActiveChange = vi.fn();
    const sort = { key: "total", dir: "asc" as const };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SavedFilterBar
          page="quotes"
          currentFilters={{ search: "acme", sort, conditions: [{ field: "total", operator: "gt", value: "5" }] }}
          onApply={onApply}
          activeFilterId={3}
          onActiveChange={onActiveChange}
        />
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByRole("button", { name: "All" }));
    expect(onActiveChange).toHaveBeenCalledWith(null);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ search: "", conditions: [], sort }));
  });
});
