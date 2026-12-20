import React from "react";
import { render, act } from "@testing-library/react-native";
import { Text } from "react-native";
import {
  QueryProvider,
  queryClient,
  shouldDehydrateQuery,
  shouldRetryQuery,
  SQLITE_VACUUM_STORAGE_KEY,
  SQLITE_VACUUM_INTERVAL_MS,
  STORAGE_OPTIMIZATION_DELAY_MS,
} from "@/providers/QueryProvider";
import { onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { expoDb } from "@/lib/db/client";
import { storage } from "@/lib/storage/mmkv-storage";
import { CACHED_QUERIES } from "@/constants";
import {
  AUTH_ERRORS,
  NETWORK_ERRORS,
  PLAYLIST_ERRORS,
} from "@/constants/errorMessages";

// モック
jest.mock("@tanstack/react-query-persist-client", () => ({
  PersistQueryClientProvider: jest.fn(({ children }) => <>{children}</>),
}));

jest.mock("@tanstack/react-query", () => {
  const actual = jest.requireActual("@tanstack/react-query");
  return {
    ...actual,
    onlineManager: {
      isOnline: jest.fn(),
    },
    // QueryClient はそのままでも良い（プロトタイプをスパイする）
  };
});

jest.mock("@/lib/storage/mmkv-persister", () => ({
  mmkvPersister: {},
}));

jest.mock("@/lib/db/client", () => ({
  expoDb: {
    execAsync: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock("@/lib/storage/mmkv-storage", () => ({
  storage: {
    getString: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
    getAllKeys: jest.fn(() => []),
  },
}));

jest.mock("@/constants", () => {
  const actual = jest.requireActual("@/constants");
  return {
    ...actual,
    CACHE_CONFIG: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 60 * 24,
    },
  };
});

describe("QueryProvider", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    (expoDb.execAsync as jest.Mock).mockResolvedValue(undefined);
    (storage.getString as jest.Mock).mockReturnValue(undefined);
    (onlineManager.isOnline as jest.Mock).mockReturnValue(false);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("子要素を正しくレンダリングすること", () => {
    const { getByText } = render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );
    expect(getByText("Test Child")).toBeTruthy();
  });

  it("PersistQueryClientProvider に正しいプロップスを渡すこと", () => {
    render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );

    expect(PersistQueryClientProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        client: queryClient,
        persistOptions: expect.objectContaining({
          maxAge: 1000 * 60 * 60 * 24,
          dehydrateOptions: expect.objectContaining({
            shouldDehydrateQuery,
          }),
        }),
      }),
      undefined,
    );
  });

  it("オンライン時に onSuccess が呼ばれると、ミューテーションを非ブロッキングで再開すること", async () => {
    (onlineManager.isOnline as jest.Mock).mockReturnValue(true);

    // 解決しない Promise を返しても onSuccess 自体はブロックせず即完了すること
    let resolveResume!: () => void;
    const resumeSpy = jest
      .spyOn(queryClient, "resumePausedMutations")
      .mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            resolveResume = resolve;
          }),
      );

    render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );

    const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
      .calls[0][0];

    const result = onSuccess();

    // Promise を返さず同期完了（isRestoring をブロックしない）
    expect(result).toBeUndefined();
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    resolveResume();
    resumeSpy.mockRestore();
  });

  it("resumePausedMutations が失敗してもエラーを握りつぶしてログ出力すること", async () => {
    (onlineManager.isOnline as jest.Mock).mockReturnValue(true);
    const consoleErrorSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const resumeSpy = jest
      .spyOn(queryClient, "resumePausedMutations")
      .mockRejectedValue(new Error("resume failed"));

    render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );

    const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
      .calls[0][0];
    onSuccess();

    // マイクロタスクを消化して catch ハンドラを実行させる
    await Promise.resolve();
    await Promise.resolve();

    expect(consoleErrorSpy).toHaveBeenCalled();

    resumeSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  it("オフライン時に onSuccess が呼ばれても、クエリの更新を行わないこと", async () => {
    (onlineManager.isOnline as jest.Mock).mockReturnValue(false);

    const resumeSpy = jest
      .spyOn(queryClient, "resumePausedMutations")
      .mockResolvedValue(undefined as any);

    render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );

    const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
      .calls[0][0];
    await onSuccess();

    expect(resumeSpy).not.toHaveBeenCalled();

    resumeSpy.mockRestore();
  });

  describe("ストレージ最適化と SQLite VACUUM 間引き", () => {
    it("MMKV に前回実行時刻がない場合、遅延後に VACUUM; が実行され時刻が保存されること", async () => {
      (storage.getString as jest.Mock).mockReturnValue(undefined);

      render(
        <QueryProvider>
          <Text>Test Child</Text>
        </QueryProvider>,
      );

      const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
        .calls[0][0];
      await onSuccess();

      // 遅延前はまだ実行されない
      expect(expoDb.execAsync).not.toHaveBeenCalled();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORAGE_OPTIMIZATION_DELAY_MS);
      });

      expect(expoDb.execAsync).toHaveBeenCalledWith("VACUUM;");
      expect(storage.set).toHaveBeenCalledWith(
        SQLITE_VACUUM_STORAGE_KEY,
        expect.any(String),
      );
    });

    it("前回 VACUUM から 7 日未満の場合、VACUUM; ではなく PRAGMA optimize; が実行されること", async () => {
      const twoDaysAgo = Date.now() - 1000 * 60 * 60 * 24 * 2;
      (storage.getString as jest.Mock).mockReturnValue(String(twoDaysAgo));

      render(
        <QueryProvider>
          <Text>Test Child</Text>
        </QueryProvider>,
      );

      const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
        .calls[0][0];
      await onSuccess();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORAGE_OPTIMIZATION_DELAY_MS);
      });

      expect(expoDb.execAsync).not.toHaveBeenCalledWith("VACUUM;");
      expect(expoDb.execAsync).toHaveBeenCalledWith("PRAGMA optimize;");
      expect(storage.set).not.toHaveBeenCalled();
    });

    it("前回 VACUUM から 7 日以上経過している場合、VACUUM; が再実行され時刻が更新されること", async () => {
      const eightDaysAgo =
        Date.now() - (SQLITE_VACUUM_INTERVAL_MS + 1000 * 60 * 60 * 24);
      (storage.getString as jest.Mock).mockReturnValue(String(eightDaysAgo));

      render(
        <QueryProvider>
          <Text>Test Child</Text>
        </QueryProvider>,
      );

      const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
        .calls[0][0];
      await onSuccess();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORAGE_OPTIMIZATION_DELAY_MS);
      });

      expect(expoDb.execAsync).toHaveBeenCalledWith("VACUUM;");
      expect(storage.set).toHaveBeenCalledWith(
        SQLITE_VACUUM_STORAGE_KEY,
        expect.any(String),
      );
    });

    it("遅延時間経過前にアンマウントされた場合、タイマーがキャンセルされ execAsync が呼ばれないこと", async () => {
      const { unmount } = render(
        <QueryProvider>
          <Text>Test Child</Text>
        </QueryProvider>,
      );

      const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
        .calls[0][0];
      await onSuccess();

      unmount();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORAGE_OPTIMIZATION_DELAY_MS);
      });

      expect(expoDb.execAsync).not.toHaveBeenCalled();
    });
  });

  describe("shouldDehydrateQuery（MMKV 永続化フィルタ）", () => {
    const createMockQuery = (
      queryKey: readonly unknown[],
      status: "success" | "pending" | "error" = "success",
    ) =>
      ({
        queryKey,
        state: { status },
      }) as any;

    it.each([
      [[CACHED_QUERIES.user]],
      [[CACHED_QUERIES.user, "user-1"]],
      [[CACHED_QUERIES.getPublicPlaylists, "list", 10]],
      [[CACHED_QUERIES.getPublicPlaylists, "playlist-1"]],
      [[CACHED_QUERIES.topPlayedSongs, "user-1"]],
      [[CACHED_QUERIES.songsByGenre, "City Pop"]],
    ])("成功状態の純粋リモートクエリ %j は永続化対象にする", (queryKey) => {
      expect(shouldDehydrateQuery(createMockQuery(queryKey, "success"))).toBe(
        true,
      );
    });

    it("成功状態以外（pending / error）は永続化しない", () => {
      expect(
        shouldDehydrateQuery(createMockQuery([CACHED_QUERIES.user], "pending")),
      ).toBe(false);
      expect(
        shouldDehydrateQuery(createMockQuery([CACHED_QUERIES.user], "error")),
      ).toBe(false);
    });

    it.each([
      [[CACHED_QUERIES.songs, "local"]],
      [[CACHED_QUERIES.song, "local", "song-1"]],
      [[CACHED_QUERIES.spotlights, "local"]],
      [[CACHED_QUERIES.trendsSongs, "all", "local"]],
      [[CACHED_QUERIES.getRecommendations, "user-1", "local"]],
      [[CACHED_QUERIES.songs, "sync"]],
      [[CACHED_QUERIES.likedSongs, "sync", "user-1"]],
      [[CACHED_QUERIES.songs, CACHED_QUERIES.search, "query"]],
      [[CACHED_QUERIES.playlists, CACHED_QUERIES.search, "query"]],
      [[CACHED_QUERIES.likedSongs, "user-1"]],
      [[CACHED_QUERIES.likedSongs, "user-1", "status", "song-1"]],
      [[CACHED_QUERIES.playlists, "user", "user-1"]],
      [[CACHED_QUERIES.playlistById, "playlist-1"]],
      [[CACHED_QUERIES.playlistSongs, "playlist-1"]],
      [[CACHED_QUERIES.playlistStatus, "song-1", "user-1"]],
      [[CACHED_QUERIES.downloadedSongs]],
      [[CACHED_QUERIES.downloadStatus, "song-1"]],
      [[CACHED_QUERIES.storageSize]],
    ])("SQLite由来・検索・sync・DL状態 %j は永続化から除外する", (queryKey) => {
      expect(shouldDehydrateQuery(createMockQuery(queryKey, "success"))).toBe(
        false,
      );
    });
  });

  describe("shouldRetryQuery（二重リトライ嵐防止）", () => {
    it("queryClient のデフォルト retry に shouldRetryQuery が設定されていること", () => {
      expect(queryClient.getDefaultOptions().queries?.retry).toBe(
        shouldRetryQuery,
      );
    });

    it.each([
      new Error(`${NETWORK_ERRORS.RETRY_EXHAUSTED} (Network request failed)`),
      new Error(AUTH_ERRORS.SESSION_REQUIRED),
      new Error(AUTH_ERRORS.USER_ID_REQUIRED),
      new Error(AUTH_ERRORS.ADMIN_REQUIRED),
      new Error(NETWORK_ERRORS.OFFLINE),
      new Error(PLAYLIST_ERRORS.FORBIDDEN),
      new Error("JWT expired"),
      new Error("Unauthorized"),
      new Error("Forbidden"),
      new Error("PGRST116: The result contains 0 rows"),
      new Error("HTTP 401 error"),
      new Error("Request failed with status 403"),
      new Error("Error 404"),
      Object.assign(new Error("Not Found"), { status: 404 }),
      Object.assign(new Error("Bad Request"), { status: 400 }),
    ])("非リトライ性エラー (%s) では再リトライしない", (error) => {
      expect(shouldRetryQuery(0, error)).toBe(false);
    });

    it.each([
      new Error("Request timed out after 4040ms"),
      new Error("Temporary socket error 1403"),
      new Error("Connection reset on port 5401"),
    ])(
      "数値の部分一致（4040 / 1403 / 5401 等）を HTTP 4xx と誤判定せずリトライを許可する (%s)",
      (error) => {
        expect(shouldRetryQuery(0, error)).toBe(true);
      },
    );

    it("一時的なネットワーク/サーバーエラーは上限回数までリトライを許可する", () => {
      const networkError = new Error("Network request failed");
      expect(shouldRetryQuery(0, networkError)).toBe(true);
      expect(shouldRetryQuery(1, networkError)).toBe(true);
      expect(shouldRetryQuery(2, networkError)).toBe(false);
    });
  });
});
