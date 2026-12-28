import { renderHook, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { inArray, notInArray } from "drizzle-orm";
import { useSyncPlaylists } from "@/hooks/sync/useSyncPlaylists";
import { CACHED_QUERIES } from "@/constants";
import {
  PLAYLIST_UPSERT_CHUNK_SIZE,
  PLAYLIST_SONG_UPSERT_CHUNK_SIZE,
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
    insert: jest.fn(),
    select: jest.fn(),
    delete: jest.fn(),
    transaction: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  playlists: {
    id: "playlists.id",
    userId: "playlists.userId",
  },
  playlistSongs: {
    id: "playlistSongs.id",
    playlistId: "playlistSongs.playlistId",
    songId: "playlistSongs.songId",
  },
}));

const { supabase } = require("@/lib/supabase");
const { db } = require("@/lib/db/client");
const {
  playlists: playlistsSchema,
  playlistSongs: playlistSongsSchema,
} = require("@/lib/db/schema");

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

interface TxMockOptions {
  existingPlaylistIds?: string[];
  existingPlaylistSongIds?: string[];
}

function createTxMocks({
  existingPlaylistIds = [],
  existingPlaylistSongIds = [],
}: TxMockOptions = {}) {
  const insertedTables: unknown[] = [];
  const deletedTables: unknown[] = [];
  const insertChunkSizes: number[] = [];

  const mockSelect = jest.fn(() => ({
    from: jest.fn((table: unknown) => ({
      where: jest.fn(() => ({
        all: jest.fn(() => {
          if (table === playlistsSchema) {
            return existingPlaylistIds.map((id) => ({ id }));
          }
          if (table === playlistSongsSchema) {
            return existingPlaylistSongIds.map((id) => ({ id }));
          }
          return [];
        }),
      })),
    })),
  }));

  const mockInsertRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
  const mockInsert = jest.fn((table: unknown) => {
    insertedTables.push(table);
    return {
      values: jest.fn((rows: unknown[]) => {
        insertChunkSizes.push(rows.length);
        return {
          onConflictDoUpdate: jest.fn(() => ({ run: mockInsertRun })),
        };
      }),
    };
  });

  const mockDeleteRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
  const mockDelete = jest.fn((table: unknown) => {
    deletedTables.push(table);
    return {
      where: jest.fn(() => ({ run: mockDeleteRun })),
    };
  });

  return {
    tx: {
      select: mockSelect,
      insert: mockInsert,
      delete: mockDelete,
    },
    insertedTables,
    deletedTables,
    insertChunkSizes,
    mockSelect,
    mockInsert,
    mockInsertRun,
    mockDelete,
    mockDeleteRun,
  };
}

function mockRemotePlaylistsResponse(remotePlaylists: any[]) {
  const playlistRows = remotePlaylists.map(({ playlist_songs: _songs, ...p }) => p);
  const songRows = remotePlaylists.flatMap((p) => p.playlist_songs ?? []);
  const playlistBuilder = createPaginatedResult(playlistRows);
  supabase.from = jest.fn().mockImplementation((table: string) => {
    if (table === "playlists") {
      return {
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({ order: playlistBuilder.order }),
        }),
      };
    }
    if (table === "playlist_songs") {
      return {
        select: jest.fn().mockReturnValue({
          in: jest.fn((_column: string, playlistIds: string[]) => {
            const filtered = songRows.filter((row) =>
              playlistIds.includes(row.playlist_id),
            );
            return { order: createPaginatedResult(filtered).order };
          }),
        }),
      };
    }
    return {};
  });
}

describe("useSyncPlaylists", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should not sync when userId is undefined", async () => {
    const { result } = renderHook(() => useSyncPlaylists(undefined), {
      wrapper: createWrapper(),
    });

    expect(result.current.syncedCount).toBe(0);
    expect(result.current.isSyncing).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("リモート空かつ既存プレイリストがある場合、先に孤立 playlist_songs を削除してから playlists を削除する", async () => {
    mockRemotePlaylistsResponse([]);

    const mocks = createTxMocks({ existingPlaylistIds: ["pl-1", "pl-2"] });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.deletedTables).toEqual([playlistSongsSchema, playlistsSchema]);
    expect(inArray).toHaveBeenCalledWith("playlistSongs.playlistId", [
      "pl-1",
      "pl-2",
    ]);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(2);
    expect(result.current.syncedCount).toBe(0);
  });

  it("リモート空かつ既存プレイリストがない場合、playlist_songs の delete は呼ばない", async () => {
    mockRemotePlaylistsResponse([]);

    const mocks = createTxMocks({ existingPlaylistIds: [] });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(mocks.deletedTables).toEqual([playlistsSchema]);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(1);
    expect(result.current.syncedCount).toBe(0);
  });

  it("should sync playlists with synchronous transaction, upsert, and diff delete", async () => {
    const mockRemoteSongs = [
      {
        id: "ps-1",
        playlist_id: "playlist-1",
        song_id: "song-1",
        created_at: "2024-01-01T00:00:00Z",
      },
      {
        id: "ps-2",
        playlist_id: "playlist-1",
        song_id: "song-2",
        created_at: "2024-01-02T00:00:00Z",
      },
    ];
    mockRemotePlaylistsResponse([
      {
        id: "playlist-1",
        user_id: "user-123",
        title: "My Playlist",
        image_path: "/path/to/image",
        is_public: false,
        created_at: "2024-01-01T00:00:00Z",
        playlist_songs: mockRemoteSongs,
      },
    ]);

    const mocks = createTxMocks({
      existingPlaylistIds: ["playlist-1"],
      existingPlaylistSongIds: ["ps-1", "ps-removed"],
    });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(1);
    });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.insertedTables).toEqual([playlistsSchema, playlistSongsSchema]);
    expect(mocks.mockInsertRun).toHaveBeenCalledTimes(2);
    expect(notInArray).not.toHaveBeenCalled();
    expect(inArray).toHaveBeenCalledWith("playlistSongs.id", ["ps-removed"]);
    expect(mocks.deletedTables).toEqual([playlistSongsSchema]);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(1);
  });

  it("リモート曲 0 件の残存プレイリストでローカル既存曲をすべて削除する", async () => {
    mockRemotePlaylistsResponse([
      {
        id: "playlist-1",
        user_id: "user-123",
        title: "Empty Playlist",
        image_path: null,
        is_public: false,
        created_at: "2024-01-01T00:00:00Z",
        playlist_songs: [],
      },
    ]);

    const mocks = createTxMocks({
      existingPlaylistIds: ["playlist-1"],
      existingPlaylistSongIds: ["ps-old-1", "ps-old-2"],
    });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(1);
    });

    expect(mocks.insertedTables).toEqual([playlistsSchema]);
    expect(inArray).toHaveBeenCalledWith("playlistSongs.id", [
      "ps-old-1",
      "ps-old-2",
    ]);
    expect(mocks.deletedTables).toEqual([playlistSongsSchema]);
  });

  it("削除されたプレイリストの孤立 playlist_songs と playlists の両方を削除する", async () => {
    mockRemotePlaylistsResponse([
      {
        id: "pl-keep",
        user_id: "user-123",
        title: "Keep",
        image_path: null,
        is_public: false,
        created_at: "2024-01-01T00:00:00Z",
        playlist_songs: [],
      },
    ]);

    const mocks = createTxMocks({
      existingPlaylistIds: ["pl-keep", "pl-deleted"],
      existingPlaylistSongIds: [],
    });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(1);
    });

    expect(mocks.deletedTables).toEqual([playlistSongsSchema, playlistsSchema]);
    expect(inArray).toHaveBeenCalledWith("playlistSongs.playlistId", [
      "pl-deleted",
    ]);
    expect(inArray).toHaveBeenCalledWith("playlists.id", ["pl-deleted"]);
    expect(mocks.mockDeleteRun).toHaveBeenCalledTimes(2);
  });

  it("playlists / playlist_songs がチャンクサイズを超える場合に分割 Upsert する", async () => {
    const playlistCount = PLAYLIST_UPSERT_CHUNK_SIZE + 1; // 101 -> 100, 1
    const songCount = PLAYLIST_SONG_UPSERT_CHUNK_SIZE + 1; // 201 -> 200, 1
    const remotePlaylists = Array.from({ length: playlistCount }, (_, i) => ({
      id: `pl-${i}`,
      user_id: "user-123",
      title: `Playlist ${i}`,
      image_path: null,
      is_public: false,
      created_at: "2024-01-01T00:00:00Z",
      playlist_songs:
        i === 0
          ? Array.from({ length: songCount }, (_, j) => ({
              id: `ps-${j}`,
              playlist_id: "pl-0",
              song_id: `song-${j}`,
              created_at: "2024-01-01T00:00:00Z",
            }))
          : [],
    }));
    mockRemotePlaylistsResponse(remotePlaylists);

    const mocks = createTxMocks();
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(playlistCount);
    });

    expect(mocks.insertedTables).toEqual([
      playlistsSchema,
      playlistsSchema,
      playlistSongsSchema,
      playlistSongsSchema,
    ]);
    expect(mocks.insertChunkSizes).toEqual([100, 1, 200, 1]);
    expect(mocks.mockInsertRun).toHaveBeenCalledTimes(4);
  });

  it("should handle supabase error for playlists", async () => {
    const builder = createPaginatedResult<unknown>(null, {
      message: "Network error",
    });
    supabase.from = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({ order: builder.order }),
      }),
    });

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncError).not.toBeNull();
    });
  });

  it("トランザクション内の同期エラーで syncError が設定され後続削除が止まる", async () => {
    mockRemotePlaylistsResponse([
      {
        id: "pl-1",
        user_id: "user-123",
        title: "Playlist 1",
        image_path: null,
        is_public: false,
        created_at: "2024-01-01T00:00:00Z",
        playlist_songs: [],
      },
    ]);

    const mocks = createTxMocks({ existingPlaylistIds: ["pl-1", "pl-old"] });
    mocks.mockInsertRun.mockImplementationOnce(() => {
      throw new Error("Playlist upsert failed");
    });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncError).not.toBeNull();
      expect((result.current.syncError as Error).message).toBe(
        "Playlist upsert failed"
      );
    });

    expect(mocks.mockDelete).not.toHaveBeenCalled();
  });

  it("同期成功後に playlistStatus キャッシュも無効化する", async () => {
    mockRemotePlaylistsResponse([
      {
        id: "pl-1",
        user_id: "user-123",
        title: "Playlist 1",
        image_path: null,
        is_public: false,
        created_at: "2024-01-01T00:00:00Z",
        playlist_songs: [],
      },
    ]);

    const mocks = createTxMocks({ existingPlaylistIds: ["pl-1"] });
    db.transaction = createSyncTransactionMock(mocks.tx);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useSyncPlaylists("user-123"), {
      wrapper,
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.playlistStatus],
      });
    });
  });
});
