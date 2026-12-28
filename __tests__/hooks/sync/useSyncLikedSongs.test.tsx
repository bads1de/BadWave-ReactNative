import { renderHook, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { inArray, notInArray } from "drizzle-orm";
import { useSyncLikedSongs } from "@/hooks/sync/useSyncLikedSongs";
import { CACHED_QUERIES } from "@/constants";
import {
  LIKED_SONG_UPSERT_CHUNK_SIZE,
  DELETE_ID_CHUNK_SIZE,
} from "@/lib/db/batchUtils";
import { createPaginatedResult } from "@/__tests__/helpers/supabasePaginationMock";

jest.mock("drizzle-orm", () => {
  const actual = jest.requireActual("drizzle-orm");
  return {
    ...actual,
    inArray: jest.fn(actual.inArray),
    notInArray: jest.fn(actual.notInArray),
  };
});

// モック
jest.mock("@/lib/supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

jest.mock("@/lib/db/client", () => ({
  db: {
    delete: jest.fn(),
    insert: jest.fn(),
    select: jest.fn(),
    transaction: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  likedSongs: {
    userId: "userId",
    songId: "songId",
  },
}));

const { supabase } = require("@/lib/supabase");
const { db } = require("@/lib/db/client");

// テスト用のラッパー
const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

function createSyncTransactionMock(tx: Record<string, unknown>) {
  return jest.fn((callback: (t: Record<string, unknown>) => unknown) => {
    const result = callback(tx);
    if (
      result !== null &&
      typeof result === "object" &&
      "then" in result &&
      typeof (result as PromiseLike<unknown>).then === "function"
    ) {
      throw new Error("async transaction callback is not allowed");
    }
    return result;
  });
}

function createTxMocks(existingSongIds: string[] = []) {
  const mockSelectAll = jest.fn(() =>
    existingSongIds.map((songId) => ({ songId }))
  );
  const mockSelectWhere = jest.fn(() => ({ all: mockSelectAll }));
  const mockSelectFrom = jest.fn(() => ({ where: mockSelectWhere }));
  const mockSelect = jest.fn(() => ({ from: mockSelectFrom }));

  const mockInsertRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
  const mockOnConflictDoUpdate = jest.fn(() => ({ run: mockInsertRun }));
  const mockValues = jest.fn(() => ({
    onConflictDoUpdate: mockOnConflictDoUpdate,
  }));
  const mockInsert = jest.fn(() => ({ values: mockValues }));

  const mockDeleteRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
  const mockDeleteWhere = jest.fn(() => ({ run: mockDeleteRun }));
  const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));

  return {
    tx: {
      select: mockSelect,
      insert: mockInsert,
      delete: mockDelete,
    },
    mockSelect,
    mockSelectAll,
    mockInsert,
    mockValues,
    mockOnConflictDoUpdate,
    mockInsertRun,
    mockDelete,
    mockDeleteWhere,
    mockDeleteRun,
  };
}

function mockRemoteLikesResponse(
  likes: { song_id: string; created_at: string }[]
) {
  const builder = createPaginatedResult(likes);
  supabase.from = jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({ order: builder.order }),
    }),
  });
}

describe("useSyncLikedSongs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should not sync when userId is undefined", async () => {
    const { result } = renderHook(() => useSyncLikedSongs(undefined), {
      wrapper: createWrapper(),
    });

    expect(result.current.syncedCount).toBe(0);
    expect(result.current.isSyncing).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("should handle empty remote data with synchronous transaction and .run()", async () => {
    mockRemoteLikesResponse([]);

    const mocks = createTxMocks();
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(result.current.syncedCount).toBe(0);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.mockDelete).toHaveBeenCalledTimes(1);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(1);
  });

  it("should sync remote data using synchronous transaction, chunked upsert, and inArray diff delete", async () => {
    const mockRemoteLikes = [
      { song_id: "song-1", created_at: "2024-01-01T00:00:00Z" },
      { song_id: "song-2", created_at: "2024-01-02T00:00:00Z" },
    ];
    mockRemoteLikesResponse(mockRemoteLikes);

    const mocks = createTxMocks(["song-1", "song-stale-1", "song-stale-2"]);
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(2);
    });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.mockSelectAll).toHaveBeenCalledTimes(1);
    expect(mocks.mockInsert).toHaveBeenCalledTimes(1);
    expect(mocks.mockInsertRun).toHaveBeenCalledTimes(1);
    expect(mocks.mockDelete).toHaveBeenCalledTimes(1);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(1);
    expect(notInArray).not.toHaveBeenCalled();
    expect(inArray).toHaveBeenCalledWith("songId", [
      "song-stale-1",
      "song-stale-2",
    ]);
  });

  it("ローカルに削除対象がない場合は delete を呼ばない", async () => {
    mockRemoteLikesResponse([
      { song_id: "song-1", created_at: "2024-01-01T00:00:00Z" },
    ]);

    const mocks = createTxMocks([]);
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(mocks.mockInsertRun).toHaveBeenCalledTimes(1);
    expect(mocks.mockDelete).not.toHaveBeenCalled();
  });

  it("LIKED_SONG_UPSERT_CHUNK_SIZE を超える件数をチャンク分割して Upsert する", async () => {
    const total = LIKED_SONG_UPSERT_CHUNK_SIZE * 2 + 50; // 450件 -> 200, 200, 50
    const mockRemoteLikes = Array.from({ length: total }, (_, i) => ({
      song_id: `song-${i}`,
      created_at: "2024-01-01T00:00:00Z",
    }));
    mockRemoteLikesResponse(mockRemoteLikes);

    const mocks = createTxMocks([]);
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(total);
    });

    expect(mocks.mockInsert).toHaveBeenCalledTimes(3);
    expect(mocks.mockInsertRun).toHaveBeenCalledTimes(3);
    expect(
      mocks.mockValues.mock.calls.map((args: unknown[]) =>
        (args[0] as unknown[]).length
      )
    ).toEqual([200, 200, 50]);
  });

  it("DELETE_ID_CHUNK_SIZE を超える削除対象IDをチャンク分割して inArray 削除する", async () => {
    mockRemoteLikesResponse([
      { song_id: "song-keep", created_at: "2024-01-01T00:00:00Z" },
    ]);
    const staleIds = Array.from(
      { length: DELETE_ID_CHUNK_SIZE + 1 },
      (_, i) => `stale-${i}`
    );

    const mocks = createTxMocks(["song-keep", ...staleIds]);
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(mocks.mockDelete).toHaveBeenCalledTimes(2);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(2);
    expect(inArray).toHaveBeenCalledTimes(2);
    expect(((inArray as jest.Mock).mock.calls[0][1] as string[]).length).toBe(
      500
    );
    expect(((inArray as jest.Mock).mock.calls[1][1] as string[]).length).toBe(
      1
    );
  });

  it("should handle supabase error", async () => {
    const builder = createPaginatedResult<unknown>(null, {
      message: "Network error",
    });
    supabase.from = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({ order: builder.order }),
      }),
    });

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncError).not.toBeNull();
    });

    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("should surface syncError when transaction .run() throws synchronously", async () => {
    mockRemoteLikesResponse([
      { song_id: "song-1", created_at: "2024-01-01T00:00:00Z" },
    ]);

    const mocks = createTxMocks(["song-stale"]);
    mocks.mockInsertRun.mockImplementationOnce(() => {
      throw new Error("DB Error");
    });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncError).not.toBeNull();
      expect((result.current.syncError as Error).message).toBe("DB Error");
    });

    expect(mocks.mockDelete).not.toHaveBeenCalled();
  });

  it("同期完了後にユーザー配下の一覧と個別 status の両方を無効化する", async () => {
    mockRemoteLikesResponse([
      { song_id: "song-1", created_at: "2024-01-01T00:00:00Z" },
    ]);

    const mocks = createTxMocks([]);
    db.transaction = createSyncTransactionMock(mocks.tx);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const listKey = [CACHED_QUERIES.likedSongs, "user-123"];
    const statusKey = [CACHED_QUERIES.likedSongs, "user-123", "status", "song-1"];
    const otherUserStatusKey = [
      CACHED_QUERIES.likedSongs,
      "user-999",
      "status",
      "song-1",
    ];
    queryClient.setQueryData(listKey, []);
    queryClient.setQueryData(statusKey, false);
    queryClient.setQueryData(otherUserStatusKey, true);

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSyncLikedSongs("user-123"), {
      wrapper,
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(true);
    });
    expect(queryClient.getQueryState(otherUserStatusKey)?.isInvalidated).toBe(
      false
    );
  });
});
