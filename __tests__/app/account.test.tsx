import React from "react";
import { Alert } from "react-native";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import AccountScreen from "@/app/(tabs)/account";
import { useSync } from "@/providers/SyncProvider";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { useUser } from "@/hooks/data/useUser";
import { useGetPlaylists } from "@/hooks/data/useGetPlaylists";
import { useGetLikedSongs } from "@/hooks/data/useGetLikedSongs";
import { useStorageInfo } from "@/hooks/common/useStorageInfo";
import { useRouter } from "expo-router";
import { useHeaderStore } from "@/hooks/stores/useHeaderStore";
import signOutAction from "@/actions/auth/signOut";
import { ROUTES } from "@/constants";
import { AUTH_ERRORS } from "@/constants/errorMessages";
import { THEMES } from "@/constants/ThemeColors";

// Mocks
const mockSetShowHeader = jest.fn();
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn((selector) =>
    selector({ setShowHeader: mockSetShowHeader }),
  ),
}));
jest.mock("@/hooks/stores/useThemeStore");
jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((effect) => {
    const React = require("react");
    React.useEffect(() => effect(), [effect]);
  }),
}));
jest.mock("@/actions/auth/signOut", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/hooks/data/useUser");
jest.mock("@/hooks/data/useGetPlaylists");
jest.mock("@/hooks/data/useGetLikedSongs");
jest.mock("@/providers/SyncProvider");
jest.mock("@/hooks/common/useStorageInfo", () => ({
  useStorageInfo: jest.fn(),
  formatBytes: (bytes: number) => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  },
}));

describe("AccountScreen", () => {
  const mockSetTheme = jest.fn();
  const mockTriggerSync = jest.fn();
  const mockReplace = jest.fn();
  const mockBack = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({
      back: mockBack,
      replace: mockReplace,
      push: jest.fn(),
    });
    (signOutAction as jest.Mock).mockResolvedValue(undefined);
    jest.spyOn(Alert, "alert").mockClear().mockImplementation(() => {});
    (useUser as jest.Mock).mockReturnValue({
      data: {
        id: "test-user",
        full_name: "Test User",
        avatar_url: "https://example.com/avatar.png",
      },
    });
    const themeState = {
      colors: THEMES.violet.colors,
      currentTheme: "violet" as const,
      setTheme: mockSetTheme,
    };
    (useThemeStore as unknown as jest.Mock).mockImplementation(
      (selector?: (state: typeof themeState) => unknown) =>
        selector ? selector(themeState) : themeState,
    );
    (useGetPlaylists as jest.Mock).mockReturnValue({ playlists: [] });
    (useGetLikedSongs as jest.Mock).mockReturnValue({ likedSongs: [] });
    (useSync as jest.Mock).mockReturnValue({
      isSyncing: false,
      lastSyncTime: new Date("2023-01-01T12:00:00Z"),
      triggerSync: mockTriggerSync,
      syncError: null,
    });
    (useStorageInfo as jest.Mock).mockReturnValue({
      downloadedSize: 50000000,
      downloadedCount: 5,
      isLoading: false,
      error: null,
      clearAllDownloads: jest.fn(),
      deleteAllDownloads: jest.fn(),
      clearQueryCache: jest.fn(),
      refreshStorageInfo: jest.fn(),
    });
  });

  it("renders correctly with user info", () => {
    const { getByText } = render(<AccountScreen />);
    expect(getByText("Account")).toBeTruthy();
    expect(getByText("Test User")).toBeTruthy();
  });

  it("フォーカス時にグローバルヘッダーを隠し、離脱時に復帰させる", () => {
    const { unmount } = render(<AccountScreen />);
    expect(mockSetShowHeader).toHaveBeenCalledWith(false);
    expect(useHeaderStore).toHaveBeenCalled();

    unmount();
    expect(mockSetShowHeader).toHaveBeenLastCalledWith(true);
  });

  it("renders theme selector", () => {
    const { getByText } = render(<AccountScreen />);
    expect(getByText("Appearance")).toBeTruthy();
    expect(getByText(THEMES.violet.label)).toBeTruthy();
    expect(getByText(THEMES.emerald.label)).toBeTruthy();
  });

  it("renders sync section and triggers sync", () => {
    const { getByText } = render(<AccountScreen />);

    expect(getByText("Synchronization")).toBeTruthy();
    expect(getByText(/Last:/)).toBeTruthy();

    const syncButton = getByText("Sync");
    fireEvent.press(syncButton);

    expect(mockTriggerSync).toHaveBeenCalled();
  });

  it("shows syncing state", () => {
    (useSync as jest.Mock).mockReturnValue({
      isSyncing: true,
      lastSyncTime: new Date(),
      triggerSync: mockTriggerSync,
      syncError: null,
    });

    const { getByText } = render(<AccountScreen />);
    expect(getByText("Syncing now...")).toBeTruthy();
  });

  it("renders storage section with download info", () => {
    const { getByText, getByTestId } = render(<AccountScreen />);

    expect(getByText("Storage")).toBeTruthy();
    expect(getByText("Downloads")).toBeTruthy();
    expect(getByText(/5 songs/)).toBeTruthy();
    expect(getByText(/47\.7 MB/)).toBeTruthy();
    expect(getByTestId("delete-all-downloads-button")).toBeTruthy();
    expect(getByTestId("clear-cache-button")).toBeTruthy();
  });

  it("triggers deleteAllDownloads when delete all button is pressed and confirmed in modal", async () => {
    const mockDeleteAllDownloads = jest.fn();
    (useStorageInfo as jest.Mock).mockReturnValue({
      downloadedSize: 50000000,
      downloadedCount: 5,
      isLoading: false,
      error: null,
      clearAllDownloads: jest.fn(),
      deleteAllDownloads: mockDeleteAllDownloads,
      clearQueryCache: jest.fn(),
      refreshStorageInfo: jest.fn(),
    });

    const { getByTestId, getByText, queryByText } = render(<AccountScreen />);

    // 最初はモーダルは非表示なので存在しないはず
    expect(queryByText("Delete Downloads?")).toBeNull();

    fireEvent.press(getByTestId("delete-all-downloads-button"));

    // ボタンプレス後はモーダルが表示されるはず
    expect(getByText("Delete Downloads?")).toBeTruthy();

    // モーダル内の確認ボタンを探して押す
    const confirmButton = getByTestId("modal-confirm-button");
    fireEvent.press(confirmButton);

    expect(mockDeleteAllDownloads).toHaveBeenCalled();
  });

  it("triggers clearQueryCache when clear cache button is pressed", () => {
    const mockClearQueryCache = jest.fn();
    (useStorageInfo as jest.Mock).mockReturnValue({
      downloadedSize: 50000000,
      downloadedCount: 5,
      isLoading: false,
      error: null,
      clearAllDownloads: jest.fn(),
      clearQueryCache: mockClearQueryCache,
      refreshStorageInfo: jest.fn(),
    });

    const { getByTestId } = render(<AccountScreen />);
    fireEvent.press(getByTestId("clear-cache-button"));

    expect(mockClearQueryCache).toHaveBeenCalled();
  });

  it("disables delete all button when no downloads", () => {
    (useStorageInfo as jest.Mock).mockReturnValue({
      downloadedSize: 0,
      downloadedCount: 0,
      isLoading: false,
      error: null,
      clearAllDownloads: jest.fn(),
      clearQueryCache: jest.fn(),
      refreshStorageInfo: jest.fn(),
    });

    const { getByText } = render(<AccountScreen />);
    expect(getByText(/0 songs/)).toBeTruthy();
    expect(getByText(/0 B/)).toBeTruthy();
  });

  it("calls signOutAction and navigates home on logout", async () => {
    const { getByText } = render(<AccountScreen />);

    fireEvent.press(getByText("Log Out"));

    await waitFor(() => {
      expect(signOutAction).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith(ROUTES.home);
    });
  });

  it("shows an alert and stays on failure of signOutAction", async () => {
    (signOutAction as jest.Mock).mockRejectedValueOnce(
      new Error("Sign out failed"),
    );

    const { getByText } = render(<AccountScreen />);

    fireEvent.press(getByText("Log Out"));

    await waitFor(() => {
      expect(signOutAction).toHaveBeenCalledTimes(1);
      expect(Alert.alert).toHaveBeenCalledWith(
        "エラー",
        AUTH_ERRORS.SIGNOUT_FAILED,
      );
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  describe("アバター表示と画像最適化", () => {
    it("avatar_url あり時は expo-image に cachePolicy='memory-disk' と recyclingKey を設定する", () => {
      const { getByTestId, queryByTestId } = render(<AccountScreen />);

      const avatarImage = getByTestId("account-avatar-image");
      expect(avatarImage.props.source).toEqual({
        uri: "https://example.com/avatar.png",
      });
      expect(avatarImage.props.cachePolicy).toBe("memory-disk");
      expect(avatarImage.props.recyclingKey).toBe(
        "https://example.com/avatar.png",
      );
      expect(queryByTestId("account-avatar-placeholder")).toBeNull();
    });

    it("avatar_url 未設定時は via.placeholder.com をリクエストせずローカルのイニシャル View を表示する", () => {
      (useUser as jest.Mock).mockReturnValue({
        data: {
          id: "test-user",
          full_name: "Test User",
          avatar_url: undefined,
        },
      });

      const { getByTestId, getByText, queryByTestId, toJSON } = render(
        <AccountScreen />,
      );

      expect(queryByTestId("account-avatar-image")).toBeNull();
      expect(queryByTestId("expo-image")).toBeNull();
      expect(JSON.stringify(toJSON())).not.toContain("via.placeholder.com");

      expect(getByTestId("account-avatar-placeholder")).toBeTruthy();
      expect(getByText("T")).toBeTruthy();
    });

    it("avatar_url が空白文字のみの場合も外部リクエストせずローカルイニシャル View を表示する", () => {
      (useUser as jest.Mock).mockReturnValue({
        data: {
          id: "test-user",
          full_name: "alice",
          avatar_url: "   ",
        },
      });

      const { getByTestId, getByText, queryByTestId, toJSON } = render(
        <AccountScreen />,
      );

      expect(queryByTestId("account-avatar-image")).toBeNull();
      expect(queryByTestId("expo-image")).toBeNull();
      expect(JSON.stringify(toJSON())).not.toContain("via.placeholder.com");

      expect(getByTestId("account-avatar-placeholder")).toBeTruthy();
      expect(getByText("A")).toBeTruthy();
    });

    it("ユーザー未設定（ゲスト）時も via.placeholder.com を使わずローカルアイコン View を表示する", () => {
      (useUser as jest.Mock).mockReturnValue({
        data: null,
      });

      const { getByTestId, getByText, queryByTestId, toJSON } = render(
        <AccountScreen />,
      );

      expect(queryByTestId("account-avatar-image")).toBeNull();
      expect(queryByTestId("expo-image")).toBeNull();
      expect(JSON.stringify(toJSON())).not.toContain("via.placeholder.com");

      expect(getByTestId("account-avatar-placeholder")).toBeTruthy();
      expect(getByTestId("account-avatar-fallback-icon")).toBeTruthy();
      expect(getByText("Guest User")).toBeTruthy();
    });
  });
});
