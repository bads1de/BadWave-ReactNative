import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react";
import { AuthProvider, useAuth } from "@/providers/AuthProvider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearUserLocalData } from "@/actions/auth/clearUserLocalData";
import { storage } from "@/lib/storage/mmkv-storage";
import { CACHED_QUERIES, SYNC_STORAGE_KEY } from "@/constants";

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

jest.mock("@/lib/storage/mmkv-storage", () => ({
  storage: {
    getString: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
  },
}));

const { supabase } = require("@/lib/supabase");

describe("AuthProvider", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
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
    queryClient.setQueryData([CACHED_QUERIES.likedSongs, "user-1"], [
      { id: "s1" },
    ]);
    queryClient.setQueryData(
      [CACHED_QUERIES.likedSongs, "user-1", "status", "song-1"],
      true,
    );
    queryClient.setQueryData([CACHED_QUERIES.songs], [{ id: "keep-song" }]);

    renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(authChangeHandler).toBeDefined();
    });

    await act(async () => {
      authChangeHandler?.("SIGNED_OUT", null);
    });

    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith(SYNC_STORAGE_KEY);
    expect(queryClient.getQueryData([CACHED_QUERIES.playlists])).toBeUndefined();
    expect(
      queryClient.getQueryData([CACHED_QUERIES.likedSongs, "user-1"]),
    ).toBeUndefined();
    expect(
      queryClient.getQueryData([
        CACHED_QUERIES.likedSongs,
        "user-1",
        "status",
        "song-1",
      ]),
    ).toBeUndefined();
    expect(queryClient.getQueryData([CACHED_QUERIES.songs])).toEqual([
      { id: "keep-song" },
    ]);
  });

  it("skips duplicate setSession and user query invalidation on INITIAL_SESSION with same token and user id", async () => {
    let authChangeHandler: ((event: string, session: any) => void) | undefined;
    const sessionFromGetSession = {
      access_token: "token-abc",
      user: { id: "user-1" },
    };
    const sessionFromInitialEvent = {
      access_token: "token-abc",
      user: { id: "user-1" },
    };

    supabase.auth.getSession.mockResolvedValue({
      data: { session: sessionFromGetSession },
      error: null,
    });
    supabase.auth.onAuthStateChange.mockImplementation((cb: any) => {
      authChangeHandler = cb;
      return {
        data: {
          subscription: { unsubscribe: jest.fn() },
        },
      };
    });

    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    let renderCount = 0;

    const { result } = renderHook(
      () => {
        renderCount += 1;
        return useAuth();
      },
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.session).toBe(sessionFromGetSession);
    });

    const renderCountAfterGetSession = renderCount;

    await act(async () => {
      authChangeHandler?.("INITIAL_SESSION", sessionFromInitialEvent);
    });

    // 同一トークン・同一ユーザーIDのため参照更新・余剰再レンダリングが抑止される
    expect(result.current.session).toBe(sessionFromGetSession);
    expect(renderCount).toBe(renderCountAfterGetSession);
    // INITIAL_SESSION では user クエリの無条件無効化を行わない
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.user],
    });
  });

  it("updates session and invalidates user/recommendations queries on SIGNED_IN", async () => {
    let authChangeHandler: ((event: string, session: any) => void) | undefined;
    supabase.auth.onAuthStateChange.mockImplementation((cb: any) => {
      authChangeHandler = cb;
      return {
        data: {
          subscription: { unsubscribe: jest.fn() },
        },
      };
    });

    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    const newSession = {
      access_token: "token-new",
      user: { id: "user-2" },
    };

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(authChangeHandler).toBeDefined();
    });

    await act(async () => {
      authChangeHandler?.("SIGNED_IN", newSession);
    });

    expect(result.current.session).toBe(newSession);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.user],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.getRecommendations],
    });
  });

  it("updates session when access_token changes on TOKEN_REFRESHED", async () => {
    let authChangeHandler: ((event: string, session: any) => void) | undefined;
    const initialSession = {
      access_token: "token-old",
      user: { id: "user-1" },
    };
    const refreshedSession = {
      access_token: "token-refreshed",
      user: { id: "user-1" },
    };

    supabase.auth.getSession.mockResolvedValue({
      data: { session: initialSession },
      error: null,
    });
    supabase.auth.onAuthStateChange.mockImplementation((cb: any) => {
      authChangeHandler = cb;
      return {
        data: {
          subscription: { unsubscribe: jest.fn() },
        },
      };
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.session).toBe(initialSession);
    });

    await act(async () => {
      authChangeHandler?.("TOKEN_REFRESHED", refreshedSession);
    });

    expect(result.current.session).toBe(refreshedSession);
  });
});

