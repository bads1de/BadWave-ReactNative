import React from "react";
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import HomeScreen from "@/app/(tabs)/index";

jest.mock("@/components/item/SongItem", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/board/TrendBoard", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Loading", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Error", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/board/PlaylistBoard", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/board/ForYouBoard", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/board/HeroBoard", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/stores/usePlayerStore", () => ({
  usePlayerStore: jest.fn((selector) =>
    selector({ showPlayer: false, setPlayerState: jest.fn() }),
  ),
}));
jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn((selector) =>
    selector({ currentSong: null, setCurrentSong: jest.fn() }),
  ),
}));
jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) =>
    selector({
      colors: {
        primary: "#000",
        text: "#000",
        background: "#fff",
        border: "#eee",
      },
    }),
  ),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("lucide-react-native", () => ({
  TrendingUp: "TrendingUp",
  Heart: "Heart",
  List: "List",
  Disc: "Disc",
}));

jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("@/hooks/data/useGetLocalSongs", () => ({
  useGetLocalSongs: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));

const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const { useAudioStore } = require("@/hooks/stores/useAudioStore");
const { usePlayerStore } = require("@/hooks/stores/usePlayerStore");
const { useGetLocalSongs } = require("@/hooks/data/useGetLocalSongs");

describe("HomeScreen", () => {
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
    usePlayerStore.mockImplementation((selector: (state: any) => any) =>
      selector({
        showPlayer: false,
        isMiniPlayerVisible: true,
        setPlayerState: jest.fn(),
      }),
    );
    useAudioStore.mockImplementation((selector: (state: any) => any) =>
      selector({ currentSong: null, setCurrentSong: jest.fn() }),
    );
    useGetLocalSongs.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<HomeScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("currentSong オブジェクト本体や不要な showPlayer を直接購読しない", () => {
    const mockSong = {
      id: "song-1",
      user_id: "user-1",
      title: "Test Song",
      author: "Author",
      song_path: "https://example.com/1.mp3",
      image_path: "https://example.com/1.jpg",
      count: "1",
      like_count: "1",
      created_at: "2024-01-01T00:00:00Z",
    };

    render(<HomeScreen />, { wrapper });

    // useAudioStore に渡された全セレクタがオブジェクト本体ではなく boolean のみを返すこと
    const audioSelectors = useAudioStore.mock.calls.map(
      ([selector]: [(state: any) => unknown]) =>
        selector({ currentSong: mockSong }),
    );
    expect(audioSelectors.length).toBeGreaterThan(0);
    for (const selected of audioSelectors) {
      expect(typeof selected).toBe("boolean");
    }

    // usePlayerStore は useContentBottomPadding の 2 購読（showPlayer, isMiniPlayerVisible）のみ
    expect(usePlayerStore).toHaveBeenCalledTimes(2);
  });
});


