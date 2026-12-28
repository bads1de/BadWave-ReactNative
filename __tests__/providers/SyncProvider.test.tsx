import React from "react";
import { renderHook, act } from "@testing-library/react-native";
import { SyncProvider, useSync, didSyncSucceed } from "@/providers/SyncProvider";
import { storage } from "@/lib/storage/mmkv-storage";
import { useAuth } from "@/providers/AuthProvider";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useSyncSongs } from "@/hooks/sync/useSyncSongs";
import { useSyncLikedSongs } from "@/hooks/sync/useSyncLikedSongs";
import { useSyncPlaylists } from "@/hooks/sync/useSyncPlaylists";
import { useSyncTrendSongs } from "@/hooks/sync/useSyncTrendSongs";
import { useSyncRecommendations } from "@/hooks/sync/useSyncRecommendations";
import { useSyncSpotlights } from "@/hooks/sync/useSyncSpotlights";
import { SYNC_STORAGE_KEY } from "@/constants";
import { expoDb } from "@/lib/db/client";
import { AppState, AppStateStatus } from "react-native";
import { focusManager } from "@tanstack/react-query";

// Mocks
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  focusManager: {
    setFocused: jest.fn(),
  },
}));

jest.mock("@/providers/AuthProvider");
jest.mock("@/hooks/common/useNetworkStatus");
jest.mock("@/hooks/sync/useSyncSongs");
jest.mock("@/hooks/sync/useSyncLikedSongs");
jest.mock("@/hooks/sync/useSyncPlaylists");
jest.mock("@/hooks/sync/useSyncTrendSongs");
jest.mock("@/hooks/sync/useSyncRecommendations");
jest.mock("@/hooks/sync/useSyncSpotlights");
jest.mock("@/lib/storage/mmkv-storage", () => ({
  storage: {
    getString: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
  },
}));
jest.mock("@/lib/db/client", () => ({
  expoDb: {
    execAsync: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockTriggerSync = jest.fn();

describe("SyncProvider", () => {
  let appStateCallback: ((state: AppStateStatus) => void) | null = null;
  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      session: { user: { id: "test-user" } },
    });
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: true });

    const defaultSyncHook = {
      isSyncing: false,
      syncError: null,
      triggerSync: mockTriggerSync,
    };

    (useSyncSongs as jest.Mock).mockReturnValue(defaultSyncHook);
    (useSyncLikedSongs as jest.Mock).mockReturnValue(defaultSyncHook);
    (useSyncPlaylists as jest.Mock).mockReturnValue(defaultSyncHook);
    (useSyncTrendSongs as jest.Mock).mockReturnValue(defaultSyncHook);
    (useSyncRecommendations as jest.Mock).mockReturnValue(defaultSyncHook);
    (useSyncSpotlights as jest.Mock).mockReturnValue(defaultSyncHook);

    jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_, callback) => {
        appStateCallback = callback;
        return { remove: jest.fn() } as any;
      });
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
    });
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SyncProvider>{children}</SyncProvider>
  );

  it("should load initial lastSyncTime from storage", () => {
    const mockDate = "2023-01-01T00:00:00.000Z";
    (storage.getString as jest.Mock).mockReturnValue(mockDate);

    const { result } = renderHook(() => useSync(), { wrapper });

    expect(result.current.lastSyncTime).toEqual(new Date(mockDate));
    expect(storage.getString).toHaveBeenCalledWith(SYNC_STORAGE_KEY);
  });

  it("should update lastSyncTime and save to storage after sync completion", async () => {
    (storage.getString as jest.Mock).mockReturnValue(null);
    let isSyncingStatus = false;

    // mock internal hook to use local status
    (useSyncSongs as jest.Mock).mockImplementation(() => ({
      isSyncing: isSyncingStatus,
      syncError: null,
      triggerSync: mockTriggerSync,
    }));

    const { result, rerender } = renderHook(() => useSync(), { wrapper });

    expect(result.current.lastSyncTime).toBeNull();

    await act(async () => {
      result.current.triggerSync();
    });

    expect(mockTriggerSync).toHaveBeenCalled();

    // Simulate starting sync
    isSyncingStatus = true;
    rerender({});
    expect(result.current.isSyncing).toBe(true);
    expect(result.current.lastSyncTime).toBeNull();

    // Simulate finishing sync
    await act(async () => {
      isSyncingStatus = false;
      rerender({});
    });

    expect(result.current.isSyncing).toBe(false);
    expect(result.current.lastSyncTime).toBeInstanceOf(Date);
    expect(storage.set).toHaveBeenCalledWith(
      SYNC_STORAGE_KEY,
      expect.any(String),
    );
  });

  it("should not trigger sync if offline", () => {
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: false });
    const { result } = renderHook(() => useSync(), { wrapper });

    act(() => {
      result.current.triggerSync();
    });

    expect(mockTriggerSync).not.toHaveBeenCalled();
  });

  it("should not trigger sync if AppState is not active", async () => {
    Object.defineProperty(AppState, "currentState", {
      value: "background",
      writable: true,
    });
    const { result } = renderHook(() => useSync(), { wrapper });

    await act(async () => {
      result.current.triggerSync();
    });

    expect(mockTriggerSync).not.toHaveBeenCalled();
  });

  it("should set react-query focusManager dynamically via AppState listener", () => {
    // 最初のマウント時に active => background への切り替えをシミュレート
    renderHook(() => useSync(), { wrapper });

    act(() => {
      if (appStateCallback) appStateCallback("background");
    });
    expect(focusManager.setFocused).toHaveBeenCalledWith(false);

    act(() => {
      if (appStateCallback) appStateCallback("active");
    });
    expect(focusManager.setFocused).toHaveBeenCalledWith(true);
  });

  it("should cancel pending secondary sync on unmount", async () => {
    jest.useFakeTimers();
    let resolveCoreSync!: () => void;
    const mockCoreTrigger = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCoreSync = resolve;
        })
    );
    const mockSecondaryTrigger = jest.fn().mockResolvedValue(undefined);

    (useSyncSongs as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: mockCoreTrigger,
    });
    (useSyncLikedSongs as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: jest.fn().mockResolvedValue(undefined),
    });
    (useSyncPlaylists as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: jest.fn().mockResolvedValue(undefined),
    });
    (useSyncSpotlights as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: mockSecondaryTrigger,
    });
    (useSyncRecommendations as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: mockSecondaryTrigger,
    });
    (useSyncTrendSongs as jest.Mock).mockReturnValue({
      isSyncing: false,
      syncError: null,
      triggerSync: mockSecondaryTrigger,
    });

    const { unmount } = renderHook(() => useSync(), { wrapper });

    expect(mockCoreTrigger).toHaveBeenCalled();

    unmount();
    resolveCoreSync();

    await act(async () => {
      await Promise.resolve();
      jest.advanceTimersByTime(3500);
    });

    expect(mockSecondaryTrigger).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  describe("auto-sync cooldown", () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it("lastSyncTime がクールダウン（5分）未満のとき、自動同期（core / secondary）をスキップする", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      const twoMinutesAgo = new Date("2026-12-20T11:58:00.000Z").toISOString();
      (storage.getString as jest.Mock).mockReturnValue(twoMinutesAgo);

      renderHook(() => useSync(), { wrapper });

      await act(async () => {
        await Promise.resolve();
        jest.advanceTimersByTime(3500);
      });

      expect(mockTriggerSync).not.toHaveBeenCalled();
    });

    it("クールダウン内でも手動 triggerSync() は強制実行される", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      const twoMinutesAgo = new Date("2026-12-20T11:58:00.000Z").toISOString();
      (storage.getString as jest.Mock).mockReturnValue(twoMinutesAgo);

      const { result } = renderHook(() => useSync(), { wrapper });
      expect(mockTriggerSync).not.toHaveBeenCalled();

      await act(async () => {
        result.current.triggerSync();
      });

      expect(mockTriggerSync).toHaveBeenCalledTimes(6);
    });

    it("lastSyncTime がクールダウン（5分）以上前のとき、自動同期を実行する", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      const sixMinutesAgo = new Date("2026-12-20T11:54:00.000Z").toISOString();
      (storage.getString as jest.Mock).mockReturnValue(sixMinutesAgo);

      renderHook(() => useSync(), { wrapper });

      await act(async () => {
        await Promise.resolve();
      });

      expect(mockTriggerSync).toHaveBeenCalledTimes(3);
    });

    it("lastSyncTime が不正な文字列または未来時刻のときは安全側で自動同期を実行する", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));

      // 不正な文字列
      (storage.getString as jest.Mock).mockReturnValue("invalid-date");
      const first = renderHook(() => useSync(), { wrapper });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockTriggerSync).toHaveBeenCalledTimes(3);
      first.unmount();

      mockTriggerSync.mockClear();

      // 未来時刻（端末時計巻き戻し）
      const future = new Date("2026-12-20T12:10:00.000Z").toISOString();
      (storage.getString as jest.Mock).mockReturnValue(future);
      renderHook(() => useSync(), { wrapper });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockTriggerSync).toHaveBeenCalledTimes(3);
    });

    it("初回自動同期ではコア同期完了時点でクールダウンを保存せず、周辺同期完了後に保存する", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      (storage.getString as jest.Mock).mockReturnValue(null);

      let isSyncingCore = false;
      const mockCoreTrigger = jest.fn().mockResolvedValue(undefined);
      const mockSecondaryTrigger = jest.fn().mockResolvedValue(undefined);

      (useSyncSongs as jest.Mock).mockImplementation(() => ({
        isSyncing: isSyncingCore,
        syncError: null,
        triggerSync: mockCoreTrigger,
      }));
      (useSyncLikedSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockCoreTrigger,
      });
      (useSyncPlaylists as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockCoreTrigger,
      });
      (useSyncTrendSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondaryTrigger,
      });
      (useSyncRecommendations as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondaryTrigger,
      });
      (useSyncSpotlights as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondaryTrigger,
      });

      const { rerender } = renderHook(() => useSync(), { wrapper });

      // コア同期中の true -> false 遷移をシミュレート
      act(() => {
        isSyncingCore = true;
        rerender({});
      });
      await act(async () => {
        isSyncingCore = false;
        rerender({});
        await Promise.resolve();
      });

      // 3秒経過前の時点ではクールダウンは保存されていない
      expect(mockSecondaryTrigger).not.toHaveBeenCalled();
      expect(storage.set).not.toHaveBeenCalledWith(
        SYNC_STORAGE_KEY,
        expect.any(String),
      );

      // 3秒後の周辺同期完了時に初めて保存される
      await act(async () => {
        jest.advanceTimersByTime(3100);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(mockSecondaryTrigger).toHaveBeenCalledTimes(3);
      expect(storage.set).toHaveBeenCalledWith(
        SYNC_STORAGE_KEY,
        expect.any(String),
      );
    });

    it("refetch が fulfilled でも error/skipped を返す場合は失敗として扱いクールダウンを保存しない", async () => {
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "error", isError: true, error: new Error("fail") },
        }),
      ).toBe(false);
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "success", data: { synced: 0, skipped: true } },
        }),
      ).toBe(false);
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "success", data: { synced: 1 } },
        }),
      ).toBe(true);
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "pending", isSuccess: false },
        }),
      ).toBe(false);
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "success", isSuccess: false },
        }),
      ).toBe(false);
      expect(
        didSyncSucceed({
          status: "fulfilled",
          value: { status: "success", fetchStatus: "paused" },
        }),
      ).toBe(false);
    });

    it("初回自動同期で core の refetch が error を返した場合はクールダウンを保存しない", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      (storage.getString as jest.Mock).mockReturnValue(null);

      const failedCore = jest.fn().mockResolvedValue({
        status: "error",
        isError: true,
        error: new Error("sync failed"),
      });
      const okSecondary = jest.fn().mockResolvedValue({
        status: "success",
        isSuccess: true,
        data: { synced: 1 },
      });
      (useSyncSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: failedCore,
      });
      (useSyncLikedSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: okSecondary,
      });
      (useSyncPlaylists as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: okSecondary,
      });
      (useSyncTrendSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: okSecondary,
      });
      (useSyncRecommendations as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: okSecondary,
      });
      (useSyncSpotlights as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: okSecondary,
      });

      renderHook(() => useSync(), { wrapper });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(3100);
      });

      expect(okSecondary).toHaveBeenCalled();
      expect(storage.set).not.toHaveBeenCalledWith(
        SYNC_STORAGE_KEY,
        expect.any(String),
      );
    });

    it("手動 triggerSync は予約済みの周辺自動同期タイマーをキャンセルし重複実行しない", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      (storage.getString as jest.Mock).mockReturnValue(null);

      const mockCore = jest.fn().mockResolvedValue(undefined);
      const mockSecondary = jest.fn().mockResolvedValue(undefined);
      (useSyncSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockCore,
      });
      (useSyncLikedSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockCore,
      });
      (useSyncPlaylists as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockCore,
      });
      (useSyncTrendSongs as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondary,
      });
      (useSyncRecommendations as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondary,
      });
      (useSyncSpotlights as jest.Mock).mockReturnValue({
        isSyncing: false,
        syncError: null,
        triggerSync: mockSecondary,
      });

      const { result } = renderHook(() => useSync(), { wrapper });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockSecondary).not.toHaveBeenCalled();

      let manualPromise!: Promise<void>;
      act(() => {
        manualPromise = (
          result.current.triggerSync as unknown as () => Promise<void>
        )();
      });
      expect(mockSecondary).toHaveBeenCalledTimes(3);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(4000);
        await manualPromise;
      });
      expect(mockSecondary).toHaveBeenCalledTimes(3);
    });

    it("同期中でないアイドル状態が 15 秒続いたときのみ VACUUM; / PRAGMA optimize; を 1 回実行する", async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
      // 自動同期スキップのため直近同期時刻を返す
      (storage.getString as jest.Mock).mockImplementation((key: string) => {
        if (key === SYNC_STORAGE_KEY) {
          return new Date("2026-12-20T11:59:00.000Z").toISOString();
        }
        return undefined;
      });

      let isSyncingNow = true;
      (useSyncSongs as jest.Mock).mockImplementation(() => ({
        isSyncing: isSyncingNow,
        syncError: null,
        triggerSync: mockTriggerSync,
      }));

      const { rerender } = renderHook(() => useSync(), { wrapper });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(15000);
      });
      // 同期中は実行しない
      expect(expoDb.execAsync).not.toHaveBeenCalled();

      act(() => {
        isSyncingNow = false;
        rerender({});
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(15000);
      });
      expect(expoDb.execAsync).toHaveBeenCalledTimes(1);
      expect(expoDb.execAsync).toHaveBeenCalledWith("VACUUM;");
    });
  });
});
