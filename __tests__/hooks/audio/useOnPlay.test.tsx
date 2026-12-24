import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { renderHook, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import useOnPlay from "@/hooks/audio/useOnPlay";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import usePlayHistory from "@/hooks/audio/usePlayHistory";
import { CACHED_QUERIES } from "@/constants";
import { songs } from "@/lib/db/schema";

jest.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: jest.fn(),
  },
}));

jest.mock("@/lib/db/client", () => ({
  db: {
    update: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  songs: {
    id: "id",
    playCount: "playCount",
  },
}));

jest.mock("drizzle-orm", () => ({
  eq: jest.fn(),
  sql: jest.fn(() => "play-count-expression"),
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(),
}));

jest.mock("@/hooks/audio/usePlayHistory", () => ({
  __esModule: true,
  default: jest.fn(),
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

const mockSupabaseRpc = supabase.rpc as jest.Mock;
const mockDbUpdate = db.update as jest.Mock;
const mockUseNetworkStatus = useNetworkStatus as jest.Mock;
const mockUsePlayHistory = usePlayHistory as jest.Mock;

describe("useOnPlay", () => {
  let queryClient: QueryClient;
  let mockRecordPlay: jest.Mock<any>;
  let mockSet: jest.Mock<any>;
  let mockWhere: jest.Mock<any>;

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

    // @ts-expect-error jest mock type limitation
    mockRecordPlay = jest.fn().mockResolvedValue(undefined);
    // @ts-expect-error jest mock type limitation
    mockWhere = jest.fn().mockResolvedValue(undefined);
    mockSet = jest.fn().mockReturnValue({ where: mockWhere });

    (supabase.rpc as jest.Mock<any>).mockResolvedValue({ error: null });
    mockDbUpdate.mockReturnValue({ set: mockSet });
    mockUseNetworkStatus.mockReturnValue({ isOnline: true });
    mockUsePlayHistory.mockReturnValue({ recordPlay: mockRecordPlay });
  });

  it("Supabase / SQLite 更新後、該当曲キャッシュのみパッチし topPlayedSongs は refetchType: 'none' で stale 化する", async () => {
    const song1 = { id: "song-1", title: "Song 1", count: "5" };
    const song2 = { id: "song-2", title: "Song 2", count: "2" };
    const otherList = [song2];
    const syncState = { synced: 10 };

    queryClient.setQueryData([CACHED_QUERIES.song, "local", "song-1"], song1);
    queryClient.setQueryData([CACHED_QUERIES.song, "local", "song-2"], song2);
    queryClient.setQueryData([CACHED_QUERIES.songs, "local"], [song1, song2]);
    queryClient.setQueryData([CACHED_QUERIES.songs, "sync"], syncState);
    queryClient.setQueryData([CACHED_QUERIES.songsByGenre, "Pop"], [song1]);
    queryClient.setQueryData([CACHED_QUERIES.playlistSongs, "p1"], otherList);
    queryClient.setQueryData(
      [CACHED_QUERIES.trendsSongs, "all", "local"],
      [song1],
    );
    queryClient.setQueryData(
      [CACHED_QUERIES.getRecommendations, "u1", "local"],
      [song1],
    );
    queryClient.setQueryData([CACHED_QUERIES.topPlayedSongs, "u1"], [song1]);

    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useOnPlay(), {
      wrapper: createWrapper(),
    });

    let outcome = false;
    await act(async () => {
      outcome = await result.current("song-1");
    });

    expect(outcome).toBe(true);
    expect(mockSupabaseRpc).toHaveBeenCalledWith(
      "increment_song_play_count",
      { song_id: "song-1" },
    );
    expect(mockDbUpdate).toHaveBeenCalledWith(songs);
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        playCount: "play-count-expression",
        lastPlayedAt: expect.any(Date),
      }),
    );
    expect(mockWhere).toHaveBeenCalled();
    expect(mockRecordPlay).toHaveBeenCalledWith("song-1");

    // 単曲パッチ
    expect(
      queryClient.getQueryData<any>([CACHED_QUERIES.song, "local", "song-1"])
        ?.count,
    ).toBe("6");
    expect(
      queryClient.getQueryData([CACHED_QUERIES.song, "local", "song-2"]),
    ).toBe(song2);

    // 配列キャッシュの該当要素パッチ & 非含有配列/非配列の不変維持
    expect(
      queryClient.getQueryData<any[]>([CACHED_QUERIES.songs, "local"])?.[0]
        .count,
    ).toBe("6");
    expect(
      queryClient.getQueryData<any[]>([CACHED_QUERIES.songs, "local"])?.[1],
    ).toBe(song2);
    expect(
      queryClient.getQueryData([CACHED_QUERIES.songs, "sync"]),
    ).toBe(syncState);
    expect(
      queryClient.getQueryData<any[]>([
        CACHED_QUERIES.songsByGenre,
        "Pop",
      ])?.[0].count,
    ).toBe("6");
    expect(
      queryClient.getQueryData([CACHED_QUERIES.playlistSongs, "p1"]),
    ).toBe(otherList);
    expect(
      queryClient.getQueryData<any[]>([
        CACHED_QUERIES.trendsSongs,
        "all",
        "local",
      ])?.[0].count,
    ).toBe("6");
    expect(
      queryClient.getQueryData<any[]>([
        CACHED_QUERIES.getRecommendations,
        "u1",
        "local",
      ])?.[0].count,
    ).toBe("6");

    // invalidateQueries は topPlayedSongs (refetchType: "none") の1回のみ
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.topPlayedSongs],
      refetchType: "none",
    });
  });

  it("オフラインなら何も更新しない", async () => {
    mockUseNetworkStatus.mockReturnValue({ isOnline: false });

    const { result } = renderHook(() => useOnPlay(), {
      wrapper: createWrapper(),
    });

    let outcome = true;
    await act(async () => {
      outcome = await result.current("song-1");
    });

    expect(outcome).toBe(false);
    expect(mockSupabaseRpc).not.toHaveBeenCalled();
    expect(mockDbUpdate).not.toHaveBeenCalled();
    expect(mockRecordPlay).not.toHaveBeenCalled();
  });

  it("ID が空なら何も更新しない", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    const { result } = renderHook(() => useOnPlay(), {
      wrapper: createWrapper(),
    });

    let outcome = true;
    await act(async () => {
      outcome = await result.current("");
    });

    expect(outcome).toBe(false);
    expect(mockSupabaseRpc).not.toHaveBeenCalled();
    expect(mockDbUpdate).not.toHaveBeenCalled();
    expect(mockRecordPlay).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("likedSongs と downloadedSongs のキャッシュも再生回数パッチする", async () => {
    const song1 = { id: "song-1", title: "Song 1", count: "3" };
    queryClient.setQueryData([CACHED_QUERIES.likedSongs, "u1"], [song1]);
    queryClient.setQueryData([CACHED_QUERIES.downloadedSongs], [song1]);

    const { result } = renderHook(() => useOnPlay(), {
      wrapper: createWrapper(),
    });

    let outcome = false;
    await act(async () => {
      outcome = await result.current("song-1");
    });

    expect(outcome).toBe(true);
    expect(
      queryClient.getQueryData<any[]>([CACHED_QUERIES.likedSongs, "u1"])?.[0]
        .count,
    ).toBe("4");
    expect(
      queryClient.getQueryData<any[]>([CACHED_QUERIES.downloadedSongs])?.[0]
        .count,
    ).toBe("4");
  });

  it("playHistory.recordPlay が失敗しても再生回数キャッシュパッチを実行し true を返す", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const song1 = { id: "song-1", title: "Song 1", count: "5" };
    queryClient.setQueryData([CACHED_QUERIES.song, "local", "song-1"], song1);
    queryClient.setQueryData([CACHED_QUERIES.songs, "local"], [song1]);
    mockRecordPlay.mockRejectedValueOnce(new Error("history error"));

    const { result } = renderHook(() => useOnPlay(), {
      wrapper: createWrapper(),
    });

    let outcome = false;
    await act(async () => {
      outcome = await result.current("song-1");
    });

    expect(outcome).toBe(true);
    expect(
      queryClient.getQueryData<any>([CACHED_QUERIES.song, "local", "song-1"])
        ?.count,
    ).toBe("6");
    expect(
      queryClient.getQueryData<any[]>([CACHED_QUERIES.songs, "local"])?.[0]
        .count,
    ).toBe("6");
    errorSpy.mockRestore();
  });
});
