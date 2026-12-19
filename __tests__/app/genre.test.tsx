import React from "react";
import { render, waitFor, act } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import GenreSongsScreen from "@/app/(tabs)/genre/[genre]";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("@shopify/flash-list", () => ({
  FlashList: (props: any) => {
    const React = require("react");
    const { View } = require("react-native");
    return React.createElement(
      View,
      { testID: "genre-flash-list" },
      props.ListHeaderComponent,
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
  default: () => null,
}));
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn(),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((fn) => fn()),
  useLocalSearchParams: jest.fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
  useSafeAreaInsets: jest.fn(() => ({ top: 0, bottom: 0, left: 0, right: 0 })),
}));
jest.mock("@/hooks/data/useGetSongsByGenre", () => ({
  useGetSongsByGenre: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));

const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const { useHeaderStore } = require("@/hooks/stores/useHeaderStore");
const { useRouter, useLocalSearchParams } = require("expo-router");
const { useGetSongsByGenre } = require("@/hooks/data/useGetSongsByGenre");

describe("GenreSongsScreen", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useGetSongsByGenre.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });
    useAudioPlayer.mockReturnValue({
      togglePlayPause: jest.fn(),
      currentSong: null,
    });
    const mockSetShowHeader = jest.fn();
    useHeaderStore.mockImplementation((selector: (state: { showHeader: boolean; setShowHeader: jest.Mock }) => unknown) => {
      const state = {
        showHeader: true,
        setShowHeader: mockSetShowHeader,
      };
      return selector(state);
    });
    useRouter.mockReturnValue({ back: jest.fn() });
    useLocalSearchParams.mockReturnValue({ genre: "Retro Wave" });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<GenreSongsScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("ListItem に onOpenMenu を渡し、画面にホイストした ItemOptionsSheet でメニューを開ける", async () => {
    const mockSong = {
      id: "g1",
      user_id: "u1",
      title: "Retro Track",
      author: "Synth Artist",
      song_path: "path",
      image_path: "img",
      created_at: "2024-01-01",
    };
    useGetSongsByGenre.mockReturnValue({
      data: [mockSong],
      isLoading: false,
      error: null,
    });

    render(<GenreSongsScreen />, { wrapper });

    expect(mockListItem).toHaveBeenCalledWith(
      expect.objectContaining({
        song: mockSong,
        onOpenMenu: expect.any(Function),
      }),
    );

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
});
