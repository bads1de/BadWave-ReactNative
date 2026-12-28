import React from "react";
import { render, waitFor, fireEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import {
  AppInitializerProvider,
  ORPHAN_CLEANUP_DELAY_MS,
} from "@/providers/AppInitializerProvider";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { ensurePlayerSetup } from "@/services/PlayerService";

// モック
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({
  useMigrations: jest.fn(),
}));

const mockExecSync = jest.fn();
jest.mock("@/lib/db/client", () => ({
  db: {},
  expoDb: {
    execSync: (...args: unknown[]) => mockExecSync(...args),
  },
}));

jest.mock("@/drizzle/migrations", () => ({}));

jest.mock("@/services/PlayerService", () => ({
  ensurePlayerSetup: jest.fn(),
  subscribePlayerSetupSuccess: jest.fn(),
}));

const mockCleanupOrphanedFiles = jest.fn().mockResolvedValue({ deletedCount: 0 });
jest.mock("@/hooks/audio/TrackPlayer/utils", () => ({
  getOfflineStorageService: jest.fn(() => ({
    cleanupOrphanedFiles: mockCleanupOrphanedFiles,
  })),
}));

describe("AppInitializerProvider", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ensurePlayerSetup as jest.Mock).mockResolvedValue(true);
  });

  it("マイグレーション中は初期化画面を表示し、onReady を呼ばないこと", () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: false,
      error: null,
    });
    const onReady = jest.fn();

    const { getByText, queryByText } = render(
      <AppInitializerProvider onReady={onReady}>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    expect(getByText("Initializing...")).toBeTruthy();
    expect(queryByText("Loaded")).toBeNull();
    expect(onReady).not.toHaveBeenCalled();
  });

  it("マイグレーションエラー時にエラー画面を表示し、onReady を 1 回呼ぶこと", () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: false,
      error: new Error("Migration failed"),
    });
    const onReady = jest.fn();

    const { getByText } = render(
      <AppInitializerProvider onReady={onReady}>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    expect(getByText("Database Error: Migration failed")).toBeTruthy();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("マイグレーション完了後はプレイヤー初期化完了を待たずに子要素を表示し、onReady を 1 回呼ぶこと", () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    // ensurePlayerSetup が未解決のままであっても UI をブロックしない
    (ensurePlayerSetup as jest.Mock).mockReturnValue(new Promise(() => {}));
    const onReady = jest.fn();

    const { getByText, queryByText } = render(
      <AppInitializerProvider onReady={onReady}>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    expect(getByText("Loaded")).toBeTruthy();
    expect(queryByText("Initializing...")).toBeNull();
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(ensurePlayerSetup).toHaveBeenCalledTimes(1);
    expect(mockExecSync).toHaveBeenCalledWith("PRAGMA foreign_keys = OFF;");
    expect(mockExecSync).toHaveBeenCalledTimes(1);
  });

  it("マイグレーション完了後、遅延して起動時の孤立ファイル GC を実行すること", async () => {
    jest.useFakeTimers();
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });

    render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    expect(mockCleanupOrphanedFiles).not.toHaveBeenCalled();
    jest.advanceTimersByTime(ORPHAN_CLEANUP_DELAY_MS);
    await Promise.resolve();
    expect(mockCleanupOrphanedFiles).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it("プレイヤー初期化失敗時も子要素を維持したままエラーバナーとRetryボタンを表示し、再試行で復旧すること", async () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    (ensurePlayerSetup as jest.Mock)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const { getByText, queryByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    expect(getByText("Loaded")).toBeTruthy();

    await waitFor(() => {
      expect(getByText("Retry")).toBeTruthy();
    });
    expect(getByText("Loaded")).toBeTruthy();

    fireEvent.press(getByText("Retry"));

    await waitFor(() => {
      expect(queryByText("Retry")).toBeNull();
    });
    expect(getByText("Loaded")).toBeTruthy();
    expect(ensurePlayerSetup).toHaveBeenCalledTimes(2);
  });

  it("プレイヤー初期化で例外が発生した場合もエラーバナーとRetryボタンを表示すること", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    (ensurePlayerSetup as jest.Mock).mockRejectedValueOnce(
      new Error("Audio init boom"),
    );

    const { getByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>,
    );

    await waitFor(() => {
      expect(getByText("Retry")).toBeTruthy();
    });
    expect(getByText("Player Error: Audio init boom")).toBeTruthy();
    expect(getByText("Loaded")).toBeTruthy();
    errSpy.mockRestore();
  });
});

