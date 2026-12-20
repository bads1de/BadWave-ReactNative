import React from "react";
import { render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SongDetailScreen from "@/app/(tabs)/song/[songId]";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("@/components/common/Loading", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Error", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/BackButton", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/LikeButton", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/playlist/AddPlaylist", () => ({
  __esModule: true,
  default: () => null,
}));
const mockLyric = jest.fn((_props: any) => null);
jest.mock("@/components/player/lyric", () => ({
  __esModule: true,
  default: (props: any) => mockLyric(props),
}));
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  useIsPlaying: jest.fn(() => false),
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn((selector: any) =>
    selector({ currentSong: null, repeatMode: 0, shuffle: false }),
  ),
}));
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn(),
}));
jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn(() => ({
    colors: { primary: "#D4AF37", background: "#0A0A0A", text: "#fff" },
  })),
}));
jest.mock("@/hooks/data/useGetLocalSongById", () => ({
  useGetLocalSongById: jest.fn(() => ({
    data: null,
    isLoading: false,
    error: null,
  })),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Image: (props: any) =>
      React.createElement(View, { testID: "expo-image", ...props }),
    ImageBackground: ({ children, ...props }: any) =>
      React.createElement(
        View,
        { testID: "image-background", ...props },
        children,
      ),
  };
});
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
  useSafeAreaInsets: jest.fn(() => ({ top: 0, bottom: 0, left: 0, right: 0 })),
}));
const mockUseIsFocused = jest.fn(() => true);
jest.mock("expo-router/react-navigation", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useIsFocused: () => mockUseIsFocused(),
}));
jest.mock("expo-router", () => ({
  useRouter: jest.fn(),
  useFocusEffect: jest.fn((fn) => fn()),
  useLocalSearchParams: jest.fn(),
}));

const {
  useAudioPlayer,
  useIsPlaying,
} = require("@/hooks/audio/useAudioPlayer");
const { useAudioStore } = require("@/hooks/stores/useAudioStore");
const { useHeaderStore } = require("@/hooks/stores/useHeaderStore");
const { useGetLocalSongById } = require("@/hooks/data/useGetLocalSongById");
const { useRouter, useLocalSearchParams } = require("expo-router");

describe("SongDetailScreen", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    useAudioPlayer.mockReturnValue({
      togglePlayPause: jest.fn(),
      currentSong: null,
      isPlaying: false,
    });
    useIsPlaying.mockReturnValue(false);
    useAudioStore.mockImplementation((selector: any) =>
      selector({ currentSong: null, repeatMode: 0, shuffle: false }),
    );
    useGetLocalSongById.mockReturnValue({
      data: null,
      isLoading: false,
      error: null,
    });
    const mockSetShowHeader = jest.fn();
    useHeaderStore.mockImplementation((selector: any) => {
      const state = { showHeader: true, setShowHeader: mockSetShowHeader };
      return selector(state);
    });
    useRouter.mockReturnValue({ back: jest.fn() });
    useLocalSearchParams.mockReturnValue({ songId: "test-song-id" });
    mockUseIsFocused.mockReturnValue(true);
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<SongDetailScreen />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("useAudioStore から currentSong オブジェクト本体ではなく boolean のみ購読する", () => {
    render(<SongDetailScreen />, { wrapper });

    const selector = useAudioStore.mock.calls[0][0];
    expect(selector({ currentSong: { id: "test-song-id" } })).toBe(true);
    expect(selector({ currentSong: { id: "other-song-id" } })).toBe(false);
    expect(selector({ currentSong: null })).toBe(false);
  });

  it("songId が undefined かつ currentSong が null でも isCurrentSong が false になる", () => {
    useLocalSearchParams.mockReturnValue({ songId: undefined });

    render(<SongDetailScreen />, { wrapper });

    const selector = useAudioStore.mock.calls[0][0];
    expect(selector({ currentSong: null })).toBe(false);
  });

  it("再生中トラック一致時のみ Lyric に isCurrentTrack=true を渡す", () => {
    const mockSong = {
      id: "test-song-id",
      user_id: "user-1",
      title: "Test Song",
      author: "Test Artist",
      image_path: "https://example.com/img.jpg",
      song_path: "https://example.com/song.mp3",
      lyrics: "Line 1\nLine 2",
      genre: "Pop",
      count: "10",
      like_count: "5",
      created_at: "2024-01-01T00:00:00Z",
    };
    useGetLocalSongById.mockReturnValue({
      data: mockSong,
      isLoading: false,
      error: null,
    });
    useAudioStore.mockImplementation((selector: any) =>
      selector({ currentSong: mockSong, repeatMode: 0, shuffle: false }),
    );

    render(<SongDetailScreen />, { wrapper });

    expect(mockLyric).toHaveBeenCalledWith(
      expect.objectContaining({ isCurrentTrack: true }),
    );
  });

  it("別トラック再生時は Lyric に isCurrentTrack=false を渡す", () => {
    const mockSong = {
      id: "test-song-id",
      user_id: "user-1",
      title: "Test Song",
      author: "Test Artist",
      image_path: "https://example.com/img.jpg",
      song_path: "https://example.com/song.mp3",
      lyrics: "Line 1\nLine 2",
      genre: "Pop",
      count: "10",
      like_count: "5",
      created_at: "2024-01-01T00:00:00Z",
    };
    useGetLocalSongById.mockReturnValue({
      data: mockSong,
      isLoading: false,
      error: null,
    });
    useAudioStore.mockImplementation((selector: any) =>
      selector({
        currentSong: { ...mockSong, id: "other-song-id" },
        repeatMode: 0,
        shuffle: false,
      }),
    );

    render(<SongDetailScreen />, { wrapper });

    expect(mockLyric).toHaveBeenCalledWith(
      expect.objectContaining({ isCurrentTrack: false }),
    );
  });

  it("ヒーロー expo-image に recyclingKey・cachePolicy='memory-disk'・priority='high' を設定する", () => {
    const mockSong = {
      id: "test-song-id",
      user_id: "user-1",
      title: "Test Song",
      author: "Test Artist",
      image_path: "https://example.com/img.jpg",
      song_path: "https://example.com/song.mp3",
      lyrics: "Line 1\nLine 2",
      genre: "Pop",
      count: "10",
      like_count: "5",
      created_at: "2024-01-01T00:00:00Z",
    };
    useGetLocalSongById.mockReturnValue({
      data: mockSong,
      isLoading: false,
      error: null,
    });

    const { getByTestId } = render(<SongDetailScreen />, { wrapper });
    const heroImage = getByTestId("expo-image");

    expect(heroImage.props.source).toEqual({ uri: mockSong.image_path });
    expect(heroImage.props.recyclingKey).toBe(mockSong.id);
    expect(heroImage.props.cachePolicy).toBe("memory-disk");
    expect(heroImage.props.priority).toBe("high");
  });

  it("非フォーカス時は再生中トラックでも Lyric に isCurrentTrack=false を渡す", () => {
    mockUseIsFocused.mockReturnValue(false);
    const mockSong = {
      id: "test-song-id",
      user_id: "user-1",
      title: "Test Song",
      author: "Test Artist",
      image_path: "https://example.com/img.jpg",
      song_path: "https://example.com/song.mp3",
      lyrics: "Line 1\nLine 2",
      genre: "Pop",
      count: "10",
      like_count: "5",
      created_at: "2024-01-01T00:00:00Z",
    };
    useGetLocalSongById.mockReturnValue({
      data: mockSong,
      isLoading: false,
      error: null,
    });
    useAudioStore.mockImplementation((selector: any) =>
      selector({ currentSong: mockSong, repeatMode: 0, shuffle: false }),
    );

    render(<SongDetailScreen />, { wrapper });

    expect(mockLyric).toHaveBeenCalledWith(
      expect.objectContaining({ isCurrentTrack: false }),
    );
  });

  it("useIsPlaying による再生状態変更時に再生ボタンのみ更新され、画面本体は再レンダーしない", () => {
    const { fireEvent } = require("@testing-library/react-native");
    const mockTogglePlayPause = jest.fn();
    const { usePlayControls } = require("@/hooks/audio/useAudioPlayer");
    usePlayControls.mockReturnValue({ togglePlayPause: mockTogglePlayPause });

    const mockSong = {
      id: "test-song-id",
      user_id: "user-1",
      title: "Test Song",
      author: "Test Artist",
      image_path: "https://example.com/img.jpg",
      song_path: "https://example.com/song.mp3",
      lyrics: "Line 1\nLine 2",
      genre: "Pop",
      count: "10",
      like_count: "5",
      created_at: "2024-01-01T00:00:00Z",
    };
    useGetLocalSongById.mockReturnValue({
      data: mockSong,
      isLoading: false,
      error: null,
    });
    useAudioStore.mockImplementation((selector: any) =>
      selector({ currentSong: mockSong, repeatMode: 0, shuffle: false }),
    );

    const { getByTestId } = render(<SongDetailScreen />, { wrapper });
    fireEvent.press(getByTestId("song-detail-play-button"));

    expect(mockTogglePlayPause).toHaveBeenCalledWith(mockSong);
    // SongDetailScreen 本体からは useIsPlaying を呼ばず、子ボタンでのみ購読する
    expect(useIsPlaying).toHaveBeenCalledTimes(1);
    expect(useGetLocalSongById).toHaveBeenCalledTimes(1);
  });
});
