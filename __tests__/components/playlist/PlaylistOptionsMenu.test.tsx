import React from "react";
import { Modal } from "react-native";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PlaylistOptionsMenu from "@/components/playlist/PlaylistOptionsMenu";
import { useAuth } from "@/providers/AuthProvider";
import { useMutatePlaylist } from "@/hooks/mutations/useMutatePlaylist";

// Mock dependencies
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Medium: "medium", Light: "light" },
  NotificationFeedbackType: { Success: "success" },
}));

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MockIcon = (props: any) => React.createElement(View, props);
  return {
    AlertCircle: MockIcon,
    CheckCircle2: MockIcon,
    CloudDownload: MockIcon,
    Settings2: MockIcon,
    Edit3: MockIcon,
    Globe: MockIcon,
    Lock: MockIcon,
    Trash2: MockIcon,
    Download: MockIcon,
    Check: MockIcon,
    X: MockIcon,
    ChevronRight: MockIcon,
  };
});

// expo-routerのモック
const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

// react-native-toast-messageのモック
jest.mock("react-native-toast-message", () => ({
  __esModule: true,
  default: {
    show: jest.fn(),
  },
}));

// AuthProviderのモック
jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

// useNetworkStatusのモック
jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(() => ({ isOnline: true })),
}));

// useBulkDownloadのモック
const mockStartDownload = jest.fn();
const mockStartDelete = jest.fn();
const mockCancelBulk = jest.fn();
jest.mock("@/hooks/downloads/useBulkDownload", () => ({
  useBulkDownload: jest.fn(() => ({
    status: "none",
    progress: { current: 0, total: 1 },
    startDownload: mockStartDownload,
    startDelete: mockStartDelete,
    cancel: mockCancelBulk,
    error: null,
    downloadedCount: 0,
    isDownloading: false,
  })),
}));

// action関数のモック
jest.mock("@/hooks/mutations/useMutatePlaylist", () => ({
  useMutatePlaylist: jest.fn(),
}));

// CustomAlertDialogのモック
const mockCustomAlertDialog = jest.fn();
jest.mock("@/components/common/CustomAlertDialog", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: (props: any) => {
      mockCustomAlertDialog(props);
      const { visible, onConfirm, onCancel } = props;
      return visible
        ? React.createElement(
            require("react-native").View,
            { testID: "alert-dialog" },
            [
              React.createElement(
                require("react-native").TouchableOpacity,
                {
                  testID: "confirm-button",
                  onPress: onConfirm,
                  key: "confirm",
                },
                React.createElement(
                  require("react-native").Text,
                  null,
                  "delete",
                ),
              ),
              React.createElement(
                require("react-native").TouchableOpacity,
                { testID: "cancel-button", onPress: onCancel, key: "cancel" },
                React.createElement(
                  require("react-native").Text,
                  null,
                  "cancel",
                ),
              ),
            ],
          )
        : null;
    },
  };
});

const mockTogglePublicMutate = jest.fn();
const mockDeleteMutate = jest.fn();
const mockRenameMutate = jest.fn();

describe("PlaylistOptionsMenu", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    jest.clearAllMocks();
    mockPush.mockClear();
    (useMutatePlaylist as jest.Mock).mockReturnValue({
      togglePublic: { mutate: mockTogglePublicMutate },
      remove: { mutate: mockDeleteMutate },
      rename: { mutate: mockRenameMutate },
    });

    // デフォルトのセッション設定
    (useAuth as jest.Mock).mockReturnValue({
      session: {
        user: { id: "user1" },
        access_token: "token",
        refresh_token: "refresh",
      },
      setSession: jest.fn(),
    });
  });

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  describe("レンダリングテスト", () => {
    it("オプションメニューボタンが正しくレンダリングされる", () => {
      const { getByTestId } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      const menuButton = getByTestId("menu-button");
      expect(menuButton).toBeTruthy();
    });

    it("初期状態ではオプションモーダルおよび副次モーダルが一切マウントされない", () => {
      const { queryByTestId, UNSAFE_queryAllByType } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      expect(queryByTestId("options-modal")).toBeFalsy();
      expect(queryByTestId("rename-modal")).toBeFalsy();
      expect(queryByTestId("alert-dialog")).toBeFalsy();
      expect(UNSAFE_queryAllByType(Modal)).toHaveLength(0);
      expect(mockCustomAlertDialog).not.toHaveBeenCalled();
    });
  });

  describe("オプションモーダルの表示/非表示", () => {
    it("メニューボタンをタップするとオプションモーダルのみがマウントされる", () => {
      const { getByTestId, UNSAFE_queryAllByType } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));
      expect(getByTestId("options-modal")).toBeTruthy();
      expect(UNSAFE_queryAllByType(Modal)).toHaveLength(1);
      expect(mockCustomAlertDialog).not.toHaveBeenCalled();
    });

    it("オーナーの場合、すべてのメニュー項目が表示される", () => {
      const { getByTestId, getByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));

      expect(getByText("Edit Name")).toBeTruthy();
      expect(getByText("Make Public")).toBeTruthy();
      expect(getByText("Delete Playlist")).toBeTruthy();
    });

    it("オーナーでない場合、管理メニュー項目は表示されない", () => {
      const { getByTestId, queryByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user2"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));

      expect(queryByText("Edit Name")).toBeFalsy();
      expect(queryByText("Make Public")).toBeFalsy();
      expect(queryByText("Delete Playlist")).toBeFalsy();
    });

    it("未ログインかつ userId 未取得の場合、管理メニュー項目は表示されない", () => {
      (useAuth as jest.Mock).mockReturnValue({
        session: null,
        setSession: jest.fn(),
      });

      const { getByTestId, queryByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId={undefined}
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));

      expect(queryByText("Edit Name")).toBeFalsy();
      expect(queryByText("Make Public")).toBeFalsy();
      expect(queryByText("Delete Playlist")).toBeFalsy();
    });
  });

  describe("プレイリスト名変更機能", () => {
    it("名前変更ボタンをタップするとリネームモーダルが表示される", () => {
      const { getByTestId, getByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));
      fireEvent.press(getByText("Edit Name"));

      expect(getByTestId("rename-modal")).toBeTruthy();
    });

    it("新しい名前を入力して保存ボタンをタップするとrenamePlaylistが呼ばれる", async () => {
      const { getByTestId, getByText, getByPlaceholderText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));
      fireEvent.press(getByText("Edit Name"));

      const input = getByPlaceholderText("Enter new title");
      fireEvent.changeText(input, "New Playlist Name");

      fireEvent.press(getByText("Update Name"));

      await waitFor(() => {
        expect(mockRenameMutate).toHaveBeenCalledWith(
          { playlistId: "playlist1", title: "New Playlist Name" },
          expect.objectContaining({
            onSuccess: expect.any(Function),
            onError: expect.any(Function),
          }),
        );
      });
    });
  });

  describe("削除機能", () => {
    it("削除ボタンをクリックすると警告ダイアログが遅延マウントされ、キャンセルでアンマウントされる", () => {
      const { getByTestId, getByText, queryByTestId } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));
      fireEvent.press(getByText("Delete Playlist"));

      expect(getByTestId("alert-dialog")).toBeTruthy();

      fireEvent.press(getByTestId("cancel-button"));
      expect(queryByTestId("alert-dialog")).toBeNull();
    });

    it("削除成功時にライブラリへ戻る", async () => {
      const { getByTestId, getByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
        />,
        { wrapper },
      );

      fireEvent.press(getByTestId("menu-button"));
      fireEvent.press(getByText("Delete Playlist"));
      fireEvent.press(getByTestId("confirm-button"));

      await waitFor(() => {
        expect(mockDeleteMutate).toHaveBeenCalledWith(
          { playlistId: "playlist1" },
          expect.objectContaining({
            onSuccess: expect.any(Function),
            onError: expect.any(Function),
          }),
        );
      });

      const mutationOptions = mockDeleteMutate.mock.calls[0][1];
      mutationOptions.onSuccess();

      expect(mockPush).toHaveBeenCalledWith({ pathname: "/library" });
    });
  });

  describe("一括ダウンロードモーダル遅延マウント", () => {
    it("Download All をタップしたときのみ BulkDownloadModal がマウントされる", () => {
      const mockSongs = [
        {
          id: "song1",
          title: "Song 1",
          author: "Artist 1",
          image_path: "https://example.com/1.jpg",
          song_path: "https://example.com/1.mp3",
          user_id: "user1",
          count: "0",
          like_count: "0",
          created_at: "2024-01-01",
        },
      ];

      const { getByTestId, getByText, queryByText } = render(
        <PlaylistOptionsMenu
          playlistId="playlist1"
          userId="user1"
          currentTitle="Test Playlist"
          isPublic={false}
          songs={mockSongs}
        />,
        { wrapper },
      );

      expect(queryByText("ダウンロード中...")).toBeNull();

      fireEvent.press(getByTestId("menu-button"));
      fireEvent.press(getByText("Download All"));

      expect(mockStartDownload).toHaveBeenCalledTimes(1);
      expect(getByText("ダウンロード中...")).toBeTruthy();
    });

    it("一括ダウンロードのキャンセル押下で cancel が呼ばれモーダルが閉じる", () => {
      const useBulkDownloadMock = jest.requireMock(
        "@/hooks/downloads/useBulkDownload",
      ).useBulkDownload as jest.Mock;
      const defaultImpl = useBulkDownloadMock.getMockImplementation();
      useBulkDownloadMock.mockReturnValue({
        status: "none",
        progress: { current: 2, total: 10 },
        startDownload: mockStartDownload,
        startDelete: mockStartDelete,
        cancel: mockCancelBulk,
        error: null,
        downloadedCount: 2,
        isDownloading: true,
      });

      const mockSongs = [
        {
          id: "song1",
          title: "Song 1",
          author: "Artist 1",
          image_path: "https://example.com/1.jpg",
          song_path: "https://example.com/1.mp3",
          user_id: "user1",
          count: "0",
          like_count: "0",
          created_at: "2024-01-01",
        },
      ];

      try {
        const { getByTestId, getByText, queryByText } = render(
          <PlaylistOptionsMenu
            playlistId="playlist1"
            userId="user1"
            currentTitle="Test Playlist"
            isPublic={false}
            songs={mockSongs}
          />,
          { wrapper },
        );

        fireEvent.press(getByTestId("menu-button"));
        fireEvent.press(getByText("Download All"));
        expect(getByText("キャンセル")).toBeTruthy();

        fireEvent.press(getByText("キャンセル"));
        expect(mockCancelBulk).toHaveBeenCalledTimes(1);
        expect(queryByText("ダウンロード中...")).toBeNull();
      } finally {
        if (defaultImpl) {
          useBulkDownloadMock.mockImplementation(defaultImpl);
        }
      }
    });
  });
});
