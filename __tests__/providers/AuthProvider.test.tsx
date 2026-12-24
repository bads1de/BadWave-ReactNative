import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react-native";
import { AppState, AppStateStatus } from "react-native";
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
      startAutoRefresh: jest.fn(),
      stopAutoRefresh: jest.fn(),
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

    const callOrder: string[] = [];
    const cancelSpy = jest
      .spyOn(queryClient, "cancelQueries")
      .mockImplementation(async () => {
        callOrder.push("cancel");
      });
    const removeSpy = jest
      .spyOn(queryClient, "removeQueries")
      .mockImplementation(() => {
        callOrder.push("remove");
      });

    await act(async () => {
      authChangeHandler?.("SIGNED_OUT", null);
    });

    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
    expect(storage.delete).toHaveBeenCalledWith(SYNC_STORAGE_KEY);
    expect(storage.delete).toHaveBeenCalledWith("TANSTACK_QUERY_CACHE");
    expect(callOrder[0]).toBe("cancel");
    expect(callOrder).toContain("remove");
    expect(cancelSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalled();
    cancelSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it("onAuthStateChange が先に発火した場合、遅れて解決した古い getSession() でセッションを巻き戻さない", async () => {
    let resolveGetSession!: (val: any) => void;
    let authChangeHandler: ((event: string, session: any) => void) | undefined;

    supabase.auth.getSession.mockReturnValue(
      new Promise((resolve) => {
        resolveGetSession = resolve;
      }),
    );
    supabase.auth.onAuthStateChange.mockImplementation((cb: any) => {
      authChangeHandler = cb;
      return {
        data: {
          subscription: { unsubscribe: jest.fn() },
        },
      };
    });

    const staleSession = { access_token: "stale", user: { id: "user-old" } };
    const { result } = renderHook(() => useAuth(), { wrapper });

    await act(async () => {
      authChangeHandler?.("SIGNED_OUT", null);
    });
    expect(result.current.session).toBeNull();

    await act(async () => {
      resolveGetSession({ data: { session: staleSession }, error: null });
      await Promise.resolve();
    });

    expect(result.current.session).toBeNull();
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

  it("toggles supabase.auth autoRefresh based on AppState transitions and stops on unmount", () => {
    const initialAppState = AppState.currentState;
    const appStateListeners: Array<(state: AppStateStatus) => void> = [];
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
      configurable: true,
    });
    const addListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, cb) => {
        appStateListeners.push(cb);
        return {
          remove: jest.fn(() => {
            const idx = appStateListeners.indexOf(cb);
            if (idx !== -1) appStateListeners.splice(idx, 1);
          }),
        } as any;
      });

    try {
      const { unmount } = renderHook(() => useAuth(), { wrapper });

      expect(supabase.auth.startAutoRefresh).toHaveBeenCalledTimes(1);
      expect(supabase.auth.stopAutoRefresh).not.toHaveBeenCalled();

      act(() => {
        appStateListeners.forEach((cb) => cb("background"));
      });
      expect(supabase.auth.stopAutoRefresh).toHaveBeenCalledTimes(1);

      act(() => {
        appStateListeners.forEach((cb) => cb("inactive"));
      });
      expect(supabase.auth.stopAutoRefresh).toHaveBeenCalledTimes(2);

      act(() => {
        appStateListeners.forEach((cb) => cb("active"));
      });
      expect(supabase.auth.startAutoRefresh).toHaveBeenCalledTimes(2);

      unmount();
      expect(supabase.auth.stopAutoRefresh).toHaveBeenCalledTimes(3);
    } finally {
      addListenerSpy.mockRestore();
      Object.defineProperty(AppState, "currentState", {
        value: initialAppState,
        writable: true,
        configurable: true,
      });
    }
  });

  it("calls stopAutoRefresh on mount when initial AppState is not active", () => {
    const initialAppState = AppState.currentState;
    Object.defineProperty(AppState, "currentState", {
      value: "background",
      writable: true,
      configurable: true,
    });
    const addListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockReturnValue({ remove: jest.fn() } as any);

    try {
      const { unmount } = renderHook(() => useAuth(), { wrapper });

      expect(supabase.auth.startAutoRefresh).not.toHaveBeenCalled();
      expect(supabase.auth.stopAutoRefresh).toHaveBeenCalledTimes(1);

      unmount();
    } finally {
      addListenerSpy.mockRestore();
      Object.defineProperty(AppState, "currentState", {
        value: initialAppState,
        writable: true,
        configurable: true,
      });
    }
  });

  it("clears previous user local data, sync cooldown, and query cache on direct account switch without SIGNED_OUT", async () => {
    let authChangeHandler: ((event: string, session: any) => void) | undefined;
    const sessionUserA = {
      access_token: "token-a",
      user: { id: "user-a" },
    };
    const sessionUserB = {
      access_token: "token-b",
      user: { id: "user-b" },
    };

    supabase.auth.getSession.mockResolvedValue({
      data: { session: sessionUserA },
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

    const removeQueriesSpy = jest.spyOn(queryClient, "removeQueries");
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.session).toBe(sessionUserA);
    });

    await act(async () => {
      authChangeHandler?.("SIGNED_IN", sessionUserB);
    });

    expect(result.current.session).toBe(sessionUserB);
    expect(storage.delete).toHaveBeenCalledWith(SYNC_STORAGE_KEY);
    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
    expect(removeQueriesSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.playlists],
    });
    expect(removeQueriesSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.likedSongs],
    });
  });
});

