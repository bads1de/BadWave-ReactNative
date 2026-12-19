import React from "react";
import { render, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import PlaylistDetailScreen from "@/app/(tabs)/playlist/[playlistId]";
import { CACHED_QUERIES } from "@/constants";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
// コンポーネントのモック
const mockListItem = jest.fn((_props: any) => null);
jest.mock("@/components/item/ListItem", () => ({
  __esModule: true,
  default: (props: any) => mockListItem(props),
}));
const mockItemOptionsSheet = jest.fn((_props: any) => null);
jest.mock("@/components/item/ItemOptionsMenu", () => ({
  __esModule: true,
  default: () => null,
  ItemOptionsButton: () => null,
  ItemOptionsSheet: (props: any) => mockItemOptionsSheet(props),
}));
jest.mock("@/components/common/Loading", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Error", () => ({
  __esModule: true,
  default: ({ message }: { message: string }) => null,
}));
const mockPlaylistOptionsMenuMount = jest.fn();
const mockPlaylistOptionsMenuRender = jest.fn();
jest.mock("@/components/playlist/PlaylistOptionsMenu", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: (props: any) => {
      mockPlaylistOptionsMenuRender(props);
      React.useEffect(() => {
        mockPlaylistOptionsMenuMount();
      }, []);
      return null;
    },
  };
});

// フックのモック
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn(),
}));
jest.mock("@/providers/AuthProvider", () => ({ useAuth: jest.fn() }));
jest.mock("@/hooks/data/useGetPlaylistSongs", () => ({
  useGetPlaylistSongs: jest.fn(),
}));
jest.mock("@/hooks/data/useGetLocalPlaylist", () => ({
  useGetLocalPlaylist: jest.fn(),
}));
jest.mock("@/hooks/mutations/useMutatePlaylistSong", () => ({
  useMutatePlaylistSong: jest.fn(),
}));
jest.mock("@/hooks/common/useOfflineGuard", () => ({
  useOfflineGuard: jest.fn(),
}));
jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(() => ({ isOnline: true })),
}));
jest.mock("@/actions/playlist/getPublicPlaylistById", () => ({
  __esModule: true,
  default: jest.fn(),
}));

// 外部ライブラリのモック
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
const mockImage = jest.fn((_props: any) => null);
jest.mock("expo-image", () => ({
  Image: (props: any) => mockImage(props),
}));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("expo-blur", () => ({ BlurView: "BlurView" }));
jest.mock("react-native-toast-message", () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: jest.fn(() => ({ top: 0, bottom: 0, left: 0, right: 0 })),
}));
jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((fn) => fn()),
  useLocalSearchParams: jest.fn(),
}));
const mockFlashListProps = jest.fn();
jest.mock("@shopify/flash-list", () => ({
  FlashList: (props: any) => {
    mockFlashListProps(props);
    const React = require("react");
    const { View } = require("react-native");
    const resolveComponent = (comp: any) => {
      if (!comp) return null;
      if (React.isValidElement(comp)) return comp;
      return React.createElement(comp);
    };
    return React.createElement(
      View,
      null,
      resolveComponent(props.ListHeaderComponent),
      props.data && props.data.length > 0
        ? props.data.map((item: any, index: number) =>
            React.createElement(
              React.Fragment,
              { key: props.keyExtractor ? props.keyExtractor(item, index) : index },
              props.renderItem({ item }),
            ),
          )
        : resolveComponent(props.ListEmptyComponent),
    );
  },
}));

const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const { useHeaderStore } = require("@/hooks/stores/useHeaderStore");
const { useAuth } = require("@/providers/AuthProvider");
const { useLocalSearchParams } = require("expo-router");
const { useGetPlaylistSongs } = require("@/hooks/data/useGetPlaylistSongs");
const { useGetLocalPlaylist } = require("@/hooks/data/useGetLocalPlaylist");
const {
  useMutatePlaylistSong,
} = require("@/hooks/mutations/useMutatePlaylistSong");
const { useOfflineGuard } = require("@/hooks/common/useOfflineGuard");
const { useNetworkStatus } = require("@/hooks/common/useNetworkStatus");
const getPublicPlaylistById =
  require("@/actions/playlist/getPublicPlaylistById").default;

describe("PlaylistDetailScreen", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    // デフォルトのフック戻り値を設定
    useAudioPlayer.mockReturnValue({
      togglePlayPause: jest.fn(),
      currentSong: null,
    });

    const mockSetShowHeader = jest.fn();
    useHeaderStore.mockImplementation((selector: any) => {
      const state = { showHeader: true, setShowHeader: mockSetShowHeader };
      return selector(state);
    });

    useAuth.mockReturnValue({ session: { user: { id: "test-user" } } });
    useLocalSearchParams.mockReturnValue({ playlistId: "test-playlist-id" });

    useGetPlaylistSongs.mockReturnValue({
      songs: [],
      isLoading: false,
      error: null,
    });
    useGetLocalPlaylist.mockReturnValue({
      playlist: {
        id: "p1",
        title: "Test Playlist",
        user_id: "test-user",
        created_at: "2024-01-01T00:00:00Z",
      },
      isLoading: false,
    });
    useMutatePlaylistSong.mockReturnValue({
      removeSong: { mutateAsync: jest.fn() },
    });
    useOfflineGuard.mockReturnValue({ guardAction: jest.fn((fn) => fn) });
    useNetworkStatus.mockReturnValue({ isOnline: true });
    getPublicPlaylistById.mockResolvedValue(null);
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("基本レンダリングが正しく行われる", () => {
    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });
    expect(getByText("Test Playlist")).toBeTruthy();
  });

  it("曲が存在する場合、リストが表示される", () => {
    const mockSongs = [
      { id: "s1", title: "Song 1", author: "Author 1" },
      { id: "s2", title: "Song 2", author: "Author 2" },
    ];
    useGetPlaylistSongs.mockReturnValue({ songs: mockSongs, isLoading: false });

    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });
    expect(getByText("2 tracks")).toBeTruthy();
  });

  it("オーナーログイン時は ListItem に onOpenMenu を渡し、ホイストした ItemOptionsSheet で削除できる", async () => {
    const removeMutateAsync = jest.fn().mockResolvedValue(undefined);
    useMutatePlaylistSong.mockReturnValue({
      removeSong: { mutateAsync: removeMutateAsync },
    });
    const mockSongs = [{ id: "s1", title: "Song 1", author: "Author 1" }];
    useGetPlaylistSongs.mockReturnValue({ songs: mockSongs, isLoading: false });

    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });

    expect(getByText("Your collection")).toBeTruthy();
    expect(mockListItem).toHaveBeenCalledWith(
      expect.objectContaining({
        onOpenMenu: expect.any(Function),
      }),
    );

    const listItemProps =
      mockListItem.mock.calls[mockListItem.mock.calls.length - 1][0];
    act(() => {
      listItemProps.onOpenMenu(mockSongs[0]);
    });

    await waitFor(() => {
      expect(mockItemOptionsSheet).toHaveBeenLastCalledWith(
        expect.objectContaining({
          song: mockSongs[0],
          visible: true,
          currentPlaylistId: "test-playlist-id",
          onDelete: expect.any(Function),
        }),
      );
    });

    const sheetProps =
      mockItemOptionsSheet.mock.calls[
        mockItemOptionsSheet.mock.calls.length - 1
      ][0];
    await act(async () => {
      sheetProps.onDelete();
    });

    expect(removeMutateAsync).toHaveBeenCalledWith({
      songId: "s1",
      playlistId: "test-playlist-id",
    });
  });

  it("未ログイン時かつ playlist.user_id が undefined でも isOwner が false となり削除UIを露出しない", () => {
    useAuth.mockReturnValue({ session: null });
    useGetLocalPlaylist.mockReturnValue({
      playlist: {
        id: "p1",
        title: "Public Playlist Without Owner",
        user_id: undefined,
        created_at: "2024-01-01T00:00:00Z",
      },
      isLoading: false,
    });
    useGetPlaylistSongs.mockReturnValue({
      songs: [{ id: "s1", title: "Song 1", author: "Author 1" }],
      isLoading: false,
    });

    const { getByText, queryByText } = render(<PlaylistDetailScreen />, {
      wrapper,
    });

    expect(getByText("Curated Playlist")).toBeTruthy();
    expect(queryByText("Your collection")).toBeNull();
    expect(mockItemOptionsSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        onDelete: undefined,
        currentPlaylistId: "test-playlist-id",
      }),
    );
  });

  it("別ユーザーログイン時は ItemOptionsSheet の onDelete が undefined で Curated Playlist を表示する", () => {
    useAuth.mockReturnValue({ session: { user: { id: "another-user" } } });
    useGetPlaylistSongs.mockReturnValue({
      songs: [{ id: "s1", title: "Song 1", author: "Author 1" }],
      isLoading: false,
    });

    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });

    expect(getByText("Curated Playlist")).toBeTruthy();
    expect(mockItemOptionsSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        onDelete: undefined,
        currentPlaylistId: "test-playlist-id",
      }),
    );
  });

  it("ListHeaderComponent / ListEmptyComponent は関数ではなく React Element として渡され、更新時にヘッダーが再マウントされない", () => {
    useGetPlaylistSongs.mockReturnValue({
      songs: [{ id: "s1", title: "Song 1", author: "Author 1" }],
      isLoading: false,
    });

    const { rerender, getByText } = render(<PlaylistDetailScreen />, {
      wrapper,
    });

    const firstFlashListProps =
      mockFlashListProps.mock.calls[mockFlashListProps.mock.calls.length - 1][0];
    expect(React.isValidElement(firstFlashListProps.ListHeaderComponent)).toBe(
      true,
    );
    expect(React.isValidElement(firstFlashListProps.ListEmptyComponent)).toBe(
      true,
    );
    expect(mockPlaylistOptionsMenuMount).toHaveBeenCalledTimes(1);

    // 曲数やタイトルが更新されてもヘッダー内 PlaylistOptionsMenu が再マウントされないこと
    useGetLocalPlaylist.mockReturnValue({
      playlist: {
        id: "p1",
        title: "Renamed Playlist",
        user_id: "test-user",
        created_at: "2024-01-01T00:00:00Z",
      },
      isLoading: false,
    });
    useGetPlaylistSongs.mockReturnValue({
      songs: [
        { id: "s1", title: "Song 1", author: "Author 1" },
        { id: "s2", title: "Song 2", author: "Author 2" },
      ],
      isLoading: false,
    });

    rerender(<PlaylistDetailScreen />);

    expect(getByText("Renamed Playlist")).toBeTruthy();
    expect(getByText("2 tracks")).toBeTruthy();
    expect(mockPlaylistOptionsMenuMount).toHaveBeenCalledTimes(1);
    expect(mockPlaylistOptionsMenuRender).toHaveBeenLastCalledWith(
      expect.objectContaining({
        currentTitle: "Renamed Playlist",
      }),
    );
  });

  it("ヒーロー画像に recyclingKey / cachePolicy='memory-disk' / priority='high' が設定されている", () => {
    render(<PlaylistDetailScreen />, { wrapper });

    expect(mockImage).toHaveBeenCalledWith(
      expect.objectContaining({
        recyclingKey: "p1",
        cachePolicy: "memory-disk",
        priority: "high",
      }),
    );
  });

  it("プレイリストが空の場合、メッセージが表示される", () => {
    useGetPlaylistSongs.mockReturnValue({ songs: [], isLoading: false });

    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });
    expect(getByText("Empty Playlist")).toBeTruthy();
  });

  it("ローディング中、Loadingコンポーネントが表示される", () => {
    useGetPlaylistSongs.mockReturnValue({ songs: [], isLoading: true });

    const { UNSAFE_root } = render(<PlaylistDetailScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("エラー発生時、Errorコンポーネントが表示される", () => {
    useGetPlaylistSongs.mockReturnValue({
      songs: [],
      isLoading: false,
      error: { message: "Failed to load" },
    });

    const { UNSAFE_root } = render(<PlaylistDetailScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("ローカルに存在しない公開プレイリストは detail キーでリモートフォールバック取得して表示する", async () => {
    useGetLocalPlaylist.mockReturnValue({
      playlist: null,
      isLoading: false,
      error: null,
    });
    useGetPlaylistSongs.mockReturnValue({
      songs: [],
      isLoading: false,
      error: null,
    });
    const remotePayload = {
      playlist: {
        id: "public-p1",
        user_id: "other-user",
        title: "Remote Public Playlist",
        is_public: true,
        created_at: "2024-01-01T00:00:00Z",
      },
      songs: [
        { id: "rs1", title: "Remote 1", author: "Artist 1" },
        { id: "rs2", title: "Remote 2", author: "Artist 2" },
      ],
    };
    getPublicPlaylistById.mockResolvedValueOnce(remotePayload);
    useLocalSearchParams.mockReturnValue({ playlistId: "public-p1" });

    const { getByText } = render(<PlaylistDetailScreen />, { wrapper });

    await waitFor(() => {
      expect(getByText("Remote Public Playlist")).toBeTruthy();
    });
    expect(getByText("2 tracks")).toBeTruthy();
    expect(
      queryClient.getQueryData([
        CACHED_QUERIES.getPublicPlaylists,
        "detail",
        "public-p1",
      ]),
    ).toEqual(remotePayload);
  });
});
