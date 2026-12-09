import React from "react";
import { render, act } from "@testing-library/react-native";
import { Text } from "react-native";
import {
  QueryProvider,
  queryClient,
  SQLITE_VACUUM_STORAGE_KEY,
  SQLITE_VACUUM_INTERVAL_MS,
  STORAGE_OPTIMIZATION_DELAY_MS,
} from "@/providers/QueryProvider";
import { onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { expoDb } from "@/lib/db/client";
import { storage } from "@/lib/storage/mmkv-storage";
import { QueryPersistenceManager } from "@/lib/storage/query-persistence-manager";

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

const mockCleanUpOldCache = jest.fn();
jest.mock("@/lib/storage/query-persistence-manager", () => ({
  QueryPersistenceManager: jest.fn().mockImplementation(() => ({
    cleanUpOldCache: mockCleanUpOldCache,
  })),
}));

jest.mock("@/constants", () => ({
  CACHE_CONFIG: {
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 60 * 24,
  },
}));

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
        }),
      }),
      undefined,
    );
  });

  it("オンライン時に onSuccess が呼ばれると、ミューテーションを再開すること", async () => {
    (onlineManager.isOnline as jest.Mock).mockReturnValue(true);

    // queryClient のメソッドをスパイ
    const resumeSpy = jest
      .spyOn(queryClient, "resumePausedMutations")
      .mockResolvedValue(undefined as any);

    render(
      <QueryProvider>
        <Text>Test Child</Text>
      </QueryProvider>,
    );

    // PersistQueryClientProvider の props から onSuccess を取得して実行
    const { onSuccess } = (PersistQueryClientProvider as jest.Mock).mock
      .calls[0][0];
    await onSuccess();

    expect(resumeSpy).toHaveBeenCalled();

    resumeSpy.mockRestore();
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
      expect(QueryPersistenceManager).not.toHaveBeenCalled();
      expect(mockCleanUpOldCache).not.toHaveBeenCalled();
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
});
