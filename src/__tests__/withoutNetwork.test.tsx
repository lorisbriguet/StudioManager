import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queryClient } from "../lib/queryClient";

// The database is a file on this Mac. TanStack Query expects a server: by itself it
// holds every load and every save back while there is no network, without an error.

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
const network = (state: "online" | "offline") => act(() => { window.dispatchEvent(new Event(state)); });

afterEach(() => {
  network("online");
  queryClient.clear();
});

describe("without a network", () => {
  it("still loads", async () => {
    const { result, rerender } = renderHook(
      ({ open }) => useQuery({ queryKey: ["without-network"], queryFn: async () => "loaded", enabled: open }),
      { wrapper, initialProps: { open: false } }
    );
    network("offline");
    rerender({ open: true });
    await waitFor(() => expect(result.current.data).toBe("loaded"));
  });

  it("still saves", async () => {
    const { result } = renderHook(() => useMutation({ mutationFn: async (text: string) => `${text}, saved` }), { wrapper });
    network("offline");
    act(() => result.current.mutate("typed"));
    await waitFor(() => expect(result.current.data).toBe("typed, saved"));
  });
});
