import { renderHook, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useMutatePlaylistSong } from "@/hooks/mutations/useMutatePlaylistSong";
import { CACHED_QUERIES } from "@/constants";
import addPlaylistSong from "@/actions/playlist/addPlaylistSong";

// モック
jest.mock("@/actions/playlist/addPlaylistSong", () => jest.fn());
jest.mock("@/lib/supabase", () => ({
  supabase: {
    from: jest.fn(),
  },
}));

jest.mock("@/lib/db/client", () => ({
  db: {
    insert: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  playlistSongs: {
    playlistId: "playlistId",
    songId: "songId",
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
const mockAddPlaylistSong = addPlaylistSong as jest.Mock;

/**
 * テスト用の Song オブジェクトを生成する
 * （playlistSongs キャッシュには Song が格納される）
 */
const makeSong = (id: string) => ({
  id,
  user_id: "user-1",
  author: "author",
  title: `title-${id}`,
  song_path: "path/to/song",
  image_path: "path/to/image",
  created_at: "2024-01-01T00:00:00Z",
});

describe("useMutatePlaylistSong - Optimistic Update", () => {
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
  });

  afterEach(() => {
    queryClient.clear();
  });

  describe("addSong - 楽観的更新", () => {
    it("addSong時に即座にキャッシュが更新される（楽観的更新）", async () => {
      // 初期状態: プレイリストに曲がない
      queryClient.setQueryData(
        [CACHED_QUERIES.playlistSongs, "playlist-1"],
        []
      );

      // Supabaseモック
      mockAddPlaylistSong.mockImplementation(
        async () => await new Promise((resolve) => setTimeout(resolve, 100)),
      );

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      // addSong を呼び出し（楽観的更新のために実 Song を渡す）
      act(() => {
        result.current.addSong.mutate({
          songId: "song-1",
          playlistId: "playlist-1",
          song: makeSong("song-1"),
        });
      });

      // 楽観的更新: 即座に曲がキャッシュに追加される
      await waitFor(() => {
        const cachedSongs = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlistSongs,
          "playlist-1",
        ]);
        expect(cachedSongs?.length).toBe(1);
        expect(cachedSongs?.[0].id).toBe("song-1");
      });
    });

    it("addSong 成功時にサムネイルが更新された場合は playlistById と公開プレイリストキャッシュも無効化する", async () => {
      mockAddPlaylistSong.mockResolvedValueOnce({
        playlistId: "playlist-1",
        imagePath: "https://cdn.example.com/new-thumb.jpg",
      });
      const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        await result.current.addSong.mutateAsync({
          songId: "song-1",
          playlistId: "playlist-1",
        });
      });

      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.playlistById, "playlist-1"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.getPublicPlaylists, "list"],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.getPublicPlaylists, "detail", "playlist-1"],
      });
    });

    it("addSongエラー時にキャッシュがロールバックされる", async () => {
      // 初期状態
      queryClient.setQueryData(
        [CACHED_QUERIES.playlistSongs, "playlist-1"],
        []
      );

      // Supabaseモック（エラー）
      mockAddPlaylistSong.mockRejectedValue(new Error("Error"));

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.addSong.mutate({
          songId: "song-1",
          playlistId: "playlist-1",
        });
      });

      // ロールバック: 元の空配列に戻る
      await waitFor(() => {
        const cachedSongs = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlistSongs,
          "playlist-1",
        ]);
        expect(cachedSongs?.length).toBe(0);
      });
    });
  });

  describe("removeSong - 楽観的更新", () => {
    it("removeSong時に即座にキャッシュから曲が削除される（楽観的更新）", async () => {
      // 初期状態: プレイリストに曲がある（キャッシュは Song[]）
      queryClient.setQueryData(
        [CACHED_QUERIES.playlistSongs, "playlist-1"],
        [makeSong("song-1"), makeSong("song-2")]
      );

      // Supabaseモック
      withSupabaseRetry.mockImplementation(async (_fn: () => Promise<any>) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return { data: null, error: null };
      });

      db.delete.mockReturnValue({
        where: jest.fn().mockResolvedValue(undefined),
      });

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      // removeSong を呼び出し
      act(() => {
        result.current.removeSong.mutate({
          songId: "song-1",
          playlistId: "playlist-1",
        });
      });

      // 楽観的更新: 即座に曲がキャッシュから削除される
      await waitFor(() => {
        const cachedSongs = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlistSongs,
          "playlist-1",
        ]);
        expect(cachedSongs?.length).toBe(1);
        expect(cachedSongs?.[0].id).toBe("song-2");
      });
    });

    it("removeSongエラー時にキャッシュがロールバックされる", async () => {
      // 初期状態
      const initialSongs = [makeSong("song-1")];
      queryClient.setQueryData(
        [CACHED_QUERIES.playlistSongs, "playlist-1"],
        initialSongs
      );

      // Supabaseモック（エラー = 実装の withSupabaseRetry と同じ契約）
      withSupabaseRetry.mockImplementation(async () => {
        throw new Error("Error");
      });

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.removeSong.mutate({
          songId: "song-1",
          playlistId: "playlist-1",
        });
      });

      // ロールバック: 元の状態に戻る
      await waitFor(() => {
        const cachedSongs = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlistSongs,
          "playlist-1",
        ]);
        expect(cachedSongs?.length).toBe(1);
        expect(cachedSongs?.[0].id).toBe("song-1");
      });
    });

    it("removeSong でキャッシュ未取得状態から失敗した場合は空配列を残さず削除する", async () => {
      withSupabaseRetry.mockImplementation(async () => {
        throw new Error("Error");
      });

      const { result } = renderHook(() => useMutatePlaylistSong("user-1"), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.removeSong.mutate({
          songId: "song-1",
          playlistId: "playlist-1",
        });
      });

      await waitFor(() => {
        expect(result.current.removeSong.isError).toBe(true);
      });
      expect(
        queryClient.getQueryData([CACHED_QUERIES.playlistSongs, "playlist-1"]),
      ).toBeUndefined();
    });
  });
});

