import { renderHook, act, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { useCreatePlaylist } from "@/hooks/mutations/useCreatePlaylist";
import { CACHED_QUERIES } from "@/constants";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";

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
  playlists: {
    id: "id",
    userId: "userId",
    title: "title",
    isPublic: "isPublic",
    createdAt: "createdAt",
    imagePath: "imagePath",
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

const _supabase = require("@/lib/supabase").supabase;
const { db } = require("@/lib/db/client");
const { useNetworkStatus } = require("@/hooks/common/useNetworkStatus");

describe("useCreatePlaylist", () => {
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

  it("成功時: SupabaseとSQLiteに保存し、クエリを無効化する", async () => {
    const userId = "user-123";
    const playlistData = {
      id: "playlist-1",
      created_at: "2024-01-01",
      image_path: "path/to/img",
    };

    // Supabase モック
    const mockSingle = jest
      .fn()
      .mockResolvedValue({ data: playlistData, error: null });
    const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
    const mockInsertSupabase = jest
      .fn()
      .mockReturnValue({ select: mockSelect });
    _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

    // SQLite モック
    const mockValues = jest.fn().mockResolvedValue(undefined);
    db.insert.mockReturnValue({ values: mockValues });

    const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

    const { result } = renderHook(() => useCreatePlaylist(userId), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({
        title: "My Playlist",
        isPublic: true,
      });
    });

    // Supabase 呼び出し確認
    expect(_supabase.from).toHaveBeenCalledWith("playlists");
    expect(mockInsertSupabase).toHaveBeenCalledWith({
      user_id: userId,
      title: "My Playlist",
      is_public: true,
    });

    // SQLite 呼び出し確認
    expect(db.insert).toHaveBeenCalled();
    expect(mockValues).toHaveBeenCalledWith({
      id: "playlist-1",
      userId,
      title: "My Playlist",
      isPublic: true,
      createdAt: "2024-01-01",
      imagePath: "path/to/img",
    });

    // クエリ無効化の確認
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [CACHED_QUERIES.playlists, "user", userId],
    });
  });

  it("ユーザーIDがない場合、エラーを投げる", async () => {
    const { result } = renderHook(() => useCreatePlaylist(undefined), {
      wrapper: createWrapper(),
    });

    await expect(
      result.current.mutateAsync({ title: "New Playlist" }),
    ).rejects.toThrow(AUTH_ERRORS.USER_ID_REQUIRED);
  });

  it("オフラインの場合、エラーを投げる", async () => {
    useNetworkStatus.mockReturnValue({ isOnline: false });

    const { result } = renderHook(() => useCreatePlaylist("user-123"), {
      wrapper: createWrapper(),
    });

    await expect(
      result.current.mutateAsync({ title: "New Playlist" }),
    ).rejects.toThrow(PLAYLIST_ERRORS.OFFLINE);
  });

  it("Supabaseへの挿入に失敗した場合、エラーを投げる", async () => {
    const userId = "user-123";

    // Supabase モック (エラー)
    const mockSingle = jest.fn().mockResolvedValue({
      data: null,
      error: { message: "Internal Server Error" },
    });
    const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
    const mockInsertSupabase = jest
      .fn()
      .mockReturnValue({ select: mockSelect });
    _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

    const { result } = renderHook(() => useCreatePlaylist(userId), {
      wrapper: createWrapper(),
    });

    await expect(
      result.current.mutateAsync({ title: "New Playlist" }),
    ).rejects.toThrow("Internal Server Error");

    // SQLiteには保存されないはず
    expect(db.insert).not.toHaveBeenCalled();
  });

  describe("楽観的更新", () => {
    it("mutate呼び出し時に即座にキャッシュにプレイリストが追加される", async () => {
      const userId = "user-123";

      // 初期状態: プレイリストが1つある
      queryClient.setQueryData([CACHED_QUERIES.playlists, "user", userId], [
        { id: "existing-1", title: "Existing", isPublic: false, userId },
      ]);

      // Supabase モック（遅延）
      const mockSingle = jest.fn().mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  data: {
                    id: "new-playlist-1",
                    created_at: "2024-01-01",
                    image_path: "path/to/img",
                  },
                  error: null,
                }),
              100,
            ),
          ),
      );
      const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
      const mockInsertSupabase = jest
        .fn()
        .mockReturnValue({ select: mockSelect });
      _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

      const mockValues = jest.fn().mockResolvedValue(undefined);
      db.insert.mockReturnValue({ values: mockValues });

      const { result } = renderHook(() => useCreatePlaylist(userId), {
        wrapper: createWrapper(),
      });

      // mutate を呼び出し
      act(() => {
        result.current.mutate({ title: "New Playlist" });
      });

      // 楽観的更新: 即座にキャッシュに一時的なプレイリストが追加される
      await waitFor(() => {
        const playlists = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlists,
          "user",
          userId,
        ]);
        expect(playlists?.length).toBe(2);
        expect(playlists?.[1].title).toBe("New Playlist");
        expect(playlists?.[1].id).toMatch(/^temp_/);
      });
    });

    it("楽観的更新で isPublic を is_public に反映する", async () => {
      const userId = "user-123";

      queryClient.setQueryData([CACHED_QUERIES.playlists, "user", userId], []);

      const mockSingle = jest.fn().mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  data: {
                    id: "new-playlist-1",
                    created_at: "2024-01-01",
                    image_path: "path/to/img",
                  },
                  error: null,
                }),
              100,
            ),
          ),
      );
      const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
      const mockInsertSupabase = jest
        .fn()
        .mockReturnValue({ select: mockSelect });
      _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

      const mockValues = jest.fn().mockResolvedValue(undefined);
      db.insert.mockReturnValue({ values: mockValues });

      const { result } = renderHook(() => useCreatePlaylist(userId), {
        wrapper: createWrapper(),
      });

      act(() => {
        result.current.mutate({ title: "Public Playlist", isPublic: true });
      });

      await waitFor(() => {
        const playlists = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlists,
          "user",
          userId,
        ]);
        expect(playlists?.[0].is_public).toBe(true);
      });
    });

    it("エラー時にキャッシュがロールバックされる", async () => {
      const userId = "user-123";

      queryClient.setQueryData([CACHED_QUERIES.playlists, "user", userId], [
        { id: "existing-1", title: "Existing", isPublic: false, userId },
      ]);

      // Supabase モック (エラー)
      const mockSingle = jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Internal Server Error" },
      });
      const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
      const mockInsertSupabase = jest
        .fn()
        .mockReturnValue({ select: mockSelect });
      _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

      const { result } = renderHook(() => useCreatePlaylist(userId), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.mutate({ title: "New Playlist" });
      });

      // ロールバック: 元の1つのプレイリストに戻る
      await waitFor(() => {
        const playlists = queryClient.getQueryData<any[]>([
          CACHED_QUERIES.playlists,
          "user",
          userId,
        ]);
        expect(playlists?.length).toBe(1);
        expect(playlists?.[0].id).toBe("existing-1");
      });
    });

    it("キャッシュ未取得状態から失敗した場合は temp_* のゴーストを残さずクエリを削除する", async () => {
      const userId = "user-123";
      const playlistsKey = [CACHED_QUERIES.playlists, "user", userId];

      const mockSingle = jest.fn().mockResolvedValue({
        data: null,
        error: { message: "Internal Server Error" },
      });
      const mockSelect = jest.fn().mockReturnValue({ single: mockSingle });
      const mockInsertSupabase = jest
        .fn()
        .mockReturnValue({ select: mockSelect });
      _supabase.from.mockReturnValue({ insert: mockInsertSupabase });

      const { result } = renderHook(() => useCreatePlaylist(userId), {
        wrapper: createWrapper(),
      });

      await act(async () => {
        result.current.mutate({ title: "Ghost Playlist" });
      });

      await waitFor(() => {
        expect(result.current.isError).toBe(true);
      });
      expect(queryClient.getQueryData(playlistsKey)).toBeUndefined();
    });
  });
});
