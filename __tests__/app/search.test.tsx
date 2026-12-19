import React from "react";
import { render, fireEvent, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SearchScreen from "@/app/(tabs)/search";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({
    width: 400,
    height: 800,
  }),
}));
jest.mock("@shopify/flash-list", () => ({
  FlashList: (props: any) => {
    const React = require("react");
    const { View } = require("react-native");
    return React.createElement(
      View,
      { testID: "search-flash-list" },
      props.data?.map((item: any, index: number) =>
        React.createElement(
          React.Fragment,
          { key: props.keyExtractor ? props.keyExtractor(item, index) : index },
          props.renderItem({ item, index }),
        ),
      ),
    );
  },
}));
const mockSearchBar = jest.fn((_props: any) => null);
jest.mock("@/components/search/SearchBar", () => ({
  SearchBar: (props: any) => mockSearchBar(props),
}));
const mockListItem = jest.fn((_props: any) => null);
jest.mock("@/components/item/ListItem", () => ({
  __esModule: true,
  default: (props: any) => mockListItem(props),
}));
const mockPlaylistItem = jest.fn((_props: any) => null);
jest.mock("@/components/item/PlaylistItem", () => ({
  __esModule: true,
  default: (props: any) => mockPlaylistItem(props),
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
  default: () => null,
}));
jest.mock("@/components/common/CustomButton", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/stores/useSearchHistoryStore", () => ({
  useSearchHistoryStore: jest.fn((selector?: any) => {
    const state = {
      history: [],
      addQuery: jest.fn(),
      removeQuery: jest.fn(),
      clearHistory: jest.fn(),
      loadHistory: jest.fn(),
    };
    return selector ? selector(state) : state;
  }),
}));
jest.mock("@/hooks/common/useDebounce", () => ({
  useDebounce: jest.fn((value) => value),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("expo-router", () => ({ useRouter: jest.fn() }));
jest.mock("@/actions/song/getSongsByTitle", () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock("@/actions/playlist/getPlaylistsByTitle", () => ({
  __esModule: true,
  default: jest.fn(),
}));

const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const { useRouter } = require("expo-router");
const getSongsByTitle = require("@/actions/song/getSongsByTitle").default;
const getPlaylistsByTitle =
  require("@/actions/playlist/getPlaylistsByTitle").default;

describe("SearchScreen", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAudioPlayer.mockReturnValue({
      togglePlayPause: jest.fn(),
      currentSong: null,
    });
    useRouter.mockReturnValue({ push: jest.fn() });
    getSongsByTitle.mockResolvedValue([]);
    getPlaylistsByTitle.mockResolvedValue([]);
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<SearchScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("SearchBar に不要な onInputChange を渡さない", () => {
    render(<SearchScreen />, { wrapper });

    expect(mockSearchBar).toHaveBeenCalled();
    const lastCallProps =
      mockSearchBar.mock.calls[mockSearchBar.mock.calls.length - 1][0];
    expect(lastCallProps.onInputChange).toBeUndefined();
    expect(typeof lastCallProps.onDebouncedChange).toBe("function");
    expect(typeof lastCallProps.onSubmit).toBe("function");
  });

  it("曲検索結果の ListItem に onOpenMenu を渡し、ホイストした ItemOptionsSheet を開ける", async () => {
    const mockSong = {
      id: "s1",
      user_id: "u1",
      title: "Found Song",
      author: "Found Artist",
      song_path: "path",
      image_path: "img",
      created_at: "2024-01-01",
    };
    getSongsByTitle.mockResolvedValue([mockSong]);

    render(<SearchScreen />, { wrapper });

    const searchBarProps =
      mockSearchBar.mock.calls[mockSearchBar.mock.calls.length - 1][0];
    act(() => {
      searchBarProps.onDebouncedChange("Found");
    });

    await waitFor(() => {
      expect(mockListItem).toHaveBeenCalledWith(
        expect.objectContaining({
          song: mockSong,
          onOpenMenu: expect.any(Function),
        }),
      );
    });

    const listItemProps =
      mockListItem.mock.calls[mockListItem.mock.calls.length - 1][0];
    act(() => {
      listItemProps.onOpenMenu(mockSong);
    });

    await waitFor(() => {
      expect(mockItemOptionsSheet).toHaveBeenLastCalledWith(
        expect.objectContaining({
          song: mockSong,
          visible: true,
          onClose: expect.any(Function),
        }),
      );
    });
  });

  it("プレイリスト検索結果の PlaylistItem に親で算出した width を渡す", async () => {
    const mockPlaylist = {
      id: "p1",
      user_id: "u1",
      title: "Found Playlist",
      image_path: "img",
      is_public: true,
      created_at: "2024-01-01",
    };
    getPlaylistsByTitle.mockResolvedValue([mockPlaylist]);

    const { getByText } = render(<SearchScreen />, { wrapper });

    fireEvent.press(getByText("Playlists"));

    const searchBarProps =
      mockSearchBar.mock.calls[mockSearchBar.mock.calls.length - 1][0];
    act(() => {
      searchBarProps.onDebouncedChange("Found");
    });

    const expectedWidth = (400 - 64) / 2;
    await waitFor(() => {
      expect(mockPlaylistItem).toHaveBeenCalledWith(
        expect.objectContaining({
          playlist: mockPlaylist,
          width: expectedWidth,
        }),
      );
    });
  });
});
