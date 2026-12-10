import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react";
import { AuthProvider, useAuth } from "@/providers/AuthProvider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearUserLocalData } from "@/actions/auth/clearUserLocalData";
import { CACHED_QUERIES } from "@/constants";

jest.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
      onAuthStateChange: jest.fn(),
    },
  },
}));

jest.mock("@/actions/auth/clearUserLocalData", () => ({
  clearUserLocalData: jest.fn().mockResolvedValue(undefined),
}));

const { supabase } = require("@/lib/supabase");

describe("AuthProvider", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    supabase.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });

    supabase.auth.onAuthStateChange.mockReturnValue({
      data: {
        subscription: { unsubscribe: jest.fn() },
      },
    });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );

  it("provides session context", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current).toHaveProperty("session");
      expect(result.current).toHaveProperty("setSession");
    });
  });

  it("initializes with null session", async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.session).toBeNull();
    });
  });

  it("throws error when used outside provider", () => {
    expect(() => {
      renderHook(() => useAuth());
    }).toThrow("useAuth must be used within a AuthProvider");
  });

  it("clears user local data and user queries on SIGNED_OUT while preserving songs cache", async () => {
    let authChangeHandler: ((event: string, session: any) => void) | undefined;
    supabase.auth.onAuthStateChange.mockImplementation((cb: any) => {
      authChangeHandler = cb;
      return {
        data: {
          subscription: { unsubscribe: jest.fn() },
        },
      };
    });

    queryClient.setQueryData([CACHED_QUERIES.playlists], [{ id: "p1" }]);
    queryClient.setQueryData([CACHED_QUERIES.likedSongs], [{ id: "s1" }]);
    queryClient.setQueryData([CACHED_QUERIES.songs], [{ id: "keep-song" }]);

    renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(authChangeHandler).toBeDefined();
    });

    await act(async () => {
      authChangeHandler?.("SIGNED_OUT", null);
    });

    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData([CACHED_QUERIES.playlists])).toBeUndefined();
    expect(queryClient.getQueryData([CACHED_QUERIES.likedSongs])).toBeUndefined();
    expect(queryClient.getQueryData([CACHED_QUERIES.songs])).toEqual([
      { id: "keep-song" },
    ]);
  });
});

