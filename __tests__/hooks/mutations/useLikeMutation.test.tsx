import { renderHook, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useLikeMutation } from "@/hooks/mutations/useLikeMutation";
import { CACHED_QUERIES } from "@/constants";

// モック
jest.mock("@/lib/supabase", () => ({
  supabase: {
    from: jest.fn(),
    rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

jest.mock("@/lib/db/client", () => {
  const mockDb: any = {
    insert: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn((cb: (tx: any) => any) => cb(mockDb)),
  };
  return { db: mockDb };
});

jest.mock("@/lib/db/schema", () => ({
  likedSongs: {
    userId: "userId",
    songId: "songId",
  },
  songs: {
    id: "id",
    likeCount: "likeCount",
  },
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(),
}));

jest.mock("@/lib/utils/retry", () => ({
  // 実装と同じく、result.error は例外化する
  withSupabaseRetry: jest.fn(async (fn: () => Promise<unknown>) => {
    const result = await fn();
    if (
      result !== null &&
      typeof result === "object" &&
      "error" in result &&
      (result as { error: unknown }).error
    ) {
      const err = (result as { error: { message?: string } }).error;
      throw new Error(err?.message ?? String(err));
    }
    return result;
  }),
}));

const { db } = require("@/lib/db/client");
const { useNetworkStatus } = require("@/hooks/common/useNetworkStatus");
const { withSupabaseRetry } = require("@/lib/utils/retry");

const STATUS_KEY = [CACHED_QUERIES.likedSongs, "user-1", "status", "song-1"];
const OTHER_STATUS_KEY = [
  CACHED_QUERIES.likedSongs,
  "user-1",
  "status",
  "other-song",
];
const LIST_KEY = [CACHED_QUERIES.likedSongs, "user-1"];

describe("useLikeMutation - Optimistic Update", () => {
  let queryClient: QueryClient;

  const createWrapper = () => {
    return ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    useNetworkStatus.mockReturnValue({ isOnline: true });

    const mockRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
    db.insert.mockReturnValue({
      values: jest.fn().mockReturnValue({
        onConflictDoNothing: jest.fn().mockReturnValue({ run: mockRun }),
      }),
    });
    db.delete.mockReturnValue({
      where: jest.fn().mockReturnValue({ run: mockRun }),
    });
    db.update.mockReturnValue({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({ run: mockRun }),
      }),
    });
  });

  afterEach(() => {
    queryClient.clear();
  });

  describe("楽観的更新", () => {
    it("mutate呼び出し時に即座に新キー階層キャッシュが更新される（楽観的更新）", async () => {
      queryClient.setQueryData(STATUS_KEY, false);

      withSupabaseRetry.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { data: null, error: null };
      });

      const { result } = renderHook(() => useLikeMutation("song-1", "user-1"), {
        wrapper: createWrapper(),
      });

      act(() => {
        result.current.mutate(false);
      });

      await waitFor(() => {
        expect(queryClient.getQueryData(STATUS_KEY)).toBe(true);
      });
    });

    it("エラー時にキャッシュが元の状態にロールバックされる", async () => {
      queryClient.setQueryData(STATUS_KEY, false);

      withSupabaseRetry.mockImplementation(async () => {
        throw new Error("Network error");
      });

      const { result } = renderHook(() => useLikeMutation("song-1", "user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.mutate(false);
      });

      await waitFor(() => {
        expect(queryClient.getQueryData(STATUS_KEY)).toBe(false);
      });
    });

    it("いいね解除時も楽観的更新が機能する", async () => {
      queryClient.setQueryData(STATUS_KEY, true);

      withSupabaseRetry.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { data: null, error: null };
      });

      const { result } = renderHook(() => useLikeMutation("song-1", "user-1"), {
        wrapper: createWrapper(),
      });

      act(() => {
        result.current.mutate(true);
      });

      await waitFor(() => {
        expect(queryClient.getQueryData(STATUS_KEY)).toBe(false);
      });
    });

    it("onMutateで対象 status キーのクエリがキャンセルされる", async () => {
      const cancelQueriesSpy = jest.spyOn(queryClient, "cancelQueries");

      queryClient.setQueryData(STATUS_KEY, false);

      withSupabaseRetry.mockImplementation(async () => {
        return { data: null, error: null };
      });

      const { result } = renderHook(() => useLikeMutation("song-1", "user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.mutate(false);
      });

      expect(cancelQueriesSpy).toHaveBeenCalledWith({
        queryKey: STATUS_KEY,
      });
    });

    it("onSuccess で一覧キーのみ exact: true で無効化し、他曲の status キャッシュを無効化しない", async () => {
      queryClient.setQueryData(LIST_KEY, []);
      queryClient.setQueryData(STATUS_KEY, false);
      queryClient.setQueryData(OTHER_STATUS_KEY, true);

      const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
      withSupabaseRetry.mockResolvedValue({ data: null, error: null });

      const { result } = renderHook(() => useLikeMutation("song-1", "user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        await result.current.mutateAsync(false);
      });

      expect(queryClient.getQueryData(STATUS_KEY)).toBe(true);
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: LIST_KEY,
        exact: true,
      });
      expect(queryClient.getQueryState(OTHER_STATUS_KEY)?.isInvalidated).toBe(
        false
      );
    });
  });
});
