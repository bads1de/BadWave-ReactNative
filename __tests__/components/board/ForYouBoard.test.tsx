import React from "react";
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FlashList } from "@shopify/flash-list";
import ForYouBoard from "@/components/board/ForYouBoard";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("@/components/item/SongItem", () => ({
  __esModule: true,
  default: jest.fn(() => null),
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
jest.mock("@/hooks/data/useGetLocalRecommendations", () => ({
  useGetLocalRecommendations: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));
jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(() => ({
    session: { user: { id: "test-user-id" } },
    signOut: jest.fn(),
  })),
}));

const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const {
  useGetLocalRecommendations,
} = require("@/hooks/data/useGetLocalRecommendations");
const SongItem = require("@/components/item/SongItem").default;

describe("ForYouBoard", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAudioPlayer.mockReturnValue({ onPlaySong: jest.fn() });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<ForYouBoard />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("曲データがある場合、renderItem が SongItem に明示的 key を付与せず描画すること", () => {
    const mockSongs = [
      {
        id: "rec-1",
        user_id: "u1",
        title: "Rec Song 1",
        author: "Artist 1",
        image_path: "https://example.com/1.jpg",
        song_path: "https://example.com/1.mp3",
        count: "10",
        like_count: "5",
        created_at: "2024-01-01",
      },
    ];
    useGetLocalRecommendations.mockReturnValue({
      data: mockSongs,
      isLoading: false,
      error: null,
    });
    SongItem.mockClear();

    const { UNSAFE_getByType } = render(<ForYouBoard />, { wrapper });
    const flashList = UNSAFE_getByType(FlashList);
    const renderedElement = flashList.props.renderItem({
      item: mockSongs[0],
      index: 0,
    });

    expect(renderedElement.key).toBeNull();
    expect(SongItem).toHaveBeenCalledWith(
      expect.objectContaining({
        song: mockSongs[0],
        dynamicSize: false,
      }),
      undefined,
    );
  });
});
