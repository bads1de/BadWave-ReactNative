import React from "react";
import { render, waitFor, fireEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import { AppInitializerProvider } from "@/providers/AppInitializerProvider";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { setupPlayer } from "@/services/PlayerService";

// モック
jest.mock("drizzle-orm/expo-sqlite/migrator", () => ({
  useMigrations: jest.fn(),
}));

jest.mock("@/lib/db/client", () => ({
  db: {},
}));

jest.mock("@/drizzle/migrations", () => ({}));

jest.mock("@/services/PlayerService", () => ({
  setupPlayer: jest.fn(),
}));

describe("AppInitializerProvider", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("マイグレーション中およびプレイヤーセットアップ中は初期化画面を表示すること", () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: false,
      error: null,
    });
    (setupPlayer as jest.Mock).mockResolvedValue(false);

    const { getByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>
    );

    expect(getByText("Initializing...")).toBeTruthy();
  });

  it("マイグレーションエラー時にエラー画面を表示すること", () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: false,
      error: new Error("Migration failed"),
    });

    const { getByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>
    );

    expect(getByText("Database Error: Migration failed")).toBeTruthy();
  });

  it("初期化が完了したら子要素を表示すること", async () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    (setupPlayer as jest.Mock).mockResolvedValue(true);

    const { getByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>
    );

    await waitFor(() => {
      expect(getByText("Loaded")).toBeTruthy();
    });
  });

  it("プレイヤー初期化失敗時にエラーとRetryボタンを表示し、再試行で復旧すること", async () => {
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    (setupPlayer as jest.Mock)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const { getByText, queryByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>
    );

    await waitFor(() => {
      expect(getByText("Retry")).toBeTruthy();
    });
    expect(queryByText("Loaded")).toBeNull();

    fireEvent.press(getByText("Retry"));

    await waitFor(() => {
      expect(getByText("Loaded")).toBeTruthy();
    });
    expect(setupPlayer).toHaveBeenCalledTimes(2);
  });

  it("プレイヤー初期化で例外が発生した場合もエラーとRetryボタンを表示すること", async () => {
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    (useMigrations as jest.Mock).mockReturnValue({
      success: true,
      error: null,
    });
    (setupPlayer as jest.Mock).mockRejectedValueOnce(new Error("Audio init boom"));

    const { getByText } = render(
      <AppInitializerProvider>
        <Text>Loaded</Text>
      </AppInitializerProvider>
    );

    await waitFor(() => {
      expect(getByText("Retry")).toBeTruthy();
    });
    errSpy.mockRestore();
  });
});

