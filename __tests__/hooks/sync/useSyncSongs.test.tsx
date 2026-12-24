import { renderHook, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useSyncSongs } from "@/hooks/sync/useSyncSongs";


// モック
jest.mock("@/lib/supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

jest.mock("@/lib/db/client", () => ({
  db: {
    insert: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  songs: {
    id: "id",
  },
}));

jest.mock("drizzle-orm", () => ({
  sql: jest.fn((strings) => strings[0]),
}));

const { supabase } = require("@/lib/supabase");
const { db } = require("@/lib/db/client");
const { songs } = require("@/lib/db/schema");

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

describe("useSyncSongs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should handle empty remote data", async () => {
    const mockFrom = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        order: jest.fn().mockResolvedValue({
          data: [],
          error: null,
        }),
      }),
    });
    supabase.from = mockFrom;

    const { result } = renderHook(() => useSyncSongs(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
    });

    expect(result.current.syncedCount).toBe(0);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("should sync remote songs to local db", async () => {
    const mockRemoteSongs = [
      { id: "1", user_id: "u1", title: "Song 1", author: "A1", song_path: "s1", image_path: "i1", created_at: "2024-01-01" },
      { id: "2", user_id: "u1", title: "Song 2", author: "A2", song_path: "s2", image_path: "i2", created_at: "2024-01-02" },
    ];

    const mockFrom = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        order: jest.fn().mockResolvedValue({
          data: mockRemoteSongs,
          error: null,
        }),
      }),
    });
    supabase.from = mockFrom;

    const mockRun = jest.fn(() => ({ changes: 2, lastInsertRowId: 0 }));
    const mockOnConflictDoUpdate = jest.fn(() => ({ run: mockRun }));
    const mockValues = jest.fn().mockReturnValue({
      onConflictDoUpdate: mockOnConflictDoUpdate,
    });
    db.insert.mockReturnValue({
      values: mockValues,
    });

    const { result } = renderHook(() => useSyncSongs(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(2);
    });

    expect(supabase.from).toHaveBeenCalledWith("songs");
    expect(db.insert).toHaveBeenCalledWith(songs);
    expect(mockValues).toHaveBeenCalledTimes(1);
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it("120 曲を 50 件ずつ 3 チャンクに分割して Upsert する", async () => {
    const mockRemoteSongs = Array.from({ length: 120 }, (_, i) => ({
      id: `song-${i}`,
      user_id: "u1",
      title: `Song ${i}`,
      author: "A1",
      song_path: `s-${i}`,
      image_path: `i-${i}`,
      created_at: "2024-01-01",
    }));

    supabase.from = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        order: jest.fn().mockResolvedValue({
          data: mockRemoteSongs,
          error: null,
        }),
      }),
    });

    const mockRun = jest.fn(() => ({ changes: 1, lastInsertRowId: 0 }));
    const mockOnConflictDoUpdate = jest.fn(() => ({ run: mockRun }));
    const mockValues = jest.fn().mockReturnValue({
      onConflictDoUpdate: mockOnConflictDoUpdate,
    });
    db.insert.mockReturnValue({
      values: mockValues,
    });

    const { result } = renderHook(() => useSyncSongs(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncedCount).toBe(120);
    });

    expect(db.insert).toHaveBeenCalledTimes(3);
    expect(mockValues).toHaveBeenCalledTimes(3);
    expect(
      mockValues.mock.calls.map((args: unknown[]) => (args[0] as unknown[]).length)
    ).toEqual([50, 50, 20]);
    expect(mockRun).toHaveBeenCalledTimes(3);
  });

  it("songs 同期完了時に INNER JOIN 依存の likedSongs / playlistSongs / trendsSongs / getRecommendations も無効化する", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    supabase.from = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        order: jest.fn().mockResolvedValue({
          data: [
            {
              id: "1",
              user_id: "u1",
              title: "Song 1",
              author: "A1",
              song_path: "s1",
              image_path: "i1",
              created_at: "2024-01-01",
            },
          ],
          error: null,
        }),
      }),
    });
    db.insert.mockReturnValue({
      values: jest.fn().mockReturnValue({
        onConflictDoUpdate: jest.fn(() => ({
          run: jest.fn(() => ({ changes: 1, lastInsertRowId: 0 })),
        })),
      }),
    });

    const { result } = renderHook(() => useSyncSongs(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["songs", "local"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["likedSongs"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["playlistSongs"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["trendsSongs"],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["getRecommendations"],
    });
  });

  it("should handle supabase error", async () => {
    const mockFrom = jest.fn().mockReturnValue({
      select: jest.fn().mockReturnValue({
        order: jest.fn().mockResolvedValue({
          data: null,
          error: { message: "Supabase error" },
        }),
      }),
    });
    supabase.from = mockFrom;

    const { result } = renderHook(() => useSyncSongs(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.triggerSync();
    });

    await waitFor(() => {
      expect(result.current.isSyncing).toBe(false);
      expect(result.current.syncError).not.toBeNull();
      expect(result.current.syncError?.message).toBe("Supabase error");
    });
  });
});
