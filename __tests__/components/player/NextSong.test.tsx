import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NextSong from "@/components/player/NextSong";

const mockPrefetch = jest.fn((_urls: string[]) => Promise.resolve(true));

jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MockImage = Object.assign(
    (props: Record<string, unknown>) =>
      React.createElement(View, { testID: "expo-image", ...props }),
    { prefetch: (urls: string[]) => mockPrefetch(urls) },
  );
  return {
    __esModule: true,
    Image: MockImage,
  };
});

jest.mock("@rntp/player", () => {
  return {
    RepeatMode: {
      Off: "off",
      One: "one",
      All: "all",
    },
    useActiveMediaItem: jest.fn(),
    getQueue: jest.fn(() => []),
    getActiveMediaItemIndex: jest.fn(() => null),
  };
});

jest.mock("@/hooks/stores/usePlayerStore", () => ({
  usePlayerStore: jest.fn(),
}));

jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  useAudioPlayer: jest.fn(),
  useIsPlaying: jest.fn(() => false),
}));

jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn(),
}));

jest.mock("@/components/item/SongItem", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("@/components/common/MarqueeText", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    __esModule: true,
    default: ({ text }: { text: string }) => React.createElement(Text, null, text),
  };
});

const { usePlayerStore } = require("@/hooks/stores/usePlayerStore");
const { useAudioPlayer } = require("@/hooks/audio/useAudioPlayer");
const { useAudioStore } = require("@/hooks/stores/useAudioStore");
const TrackPlayer = require("@rntp/player");

describe("NextSong", () => {
  let queryClient: QueryClient;

  const mockQueue = [
    {
      mediaId: "song1",
      title: "Current Song",
      artist: "Artist 1",
      artworkUrl: "https://example.com/art1.jpg",
    },
    {
      mediaId: "song2",
      title: "Second Song",
      artist: "Artist 2",
      artworkUrl: "https://example.com/art2.jpg",
    },
  ];

  const setAudioStoreState = (state: { repeatMode: string; shuffle: boolean }) => {
    useAudioStore.mockImplementation((selector: (s: any) => any) =>
      selector({
        currentSong: null,
        ...state,
      }),
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    usePlayerStore.mockReturnValue({
      queue: [],
      currentIndex: 0,
    });
    useAudioPlayer.mockReturnValue({
      onPlaySong: jest.fn(),
    });
    setAudioStoreState({ repeatMode: "off", shuffle: false });
    TrackPlayer.useActiveMediaItem.mockReturnValue(mockQueue[0]);
    TrackPlayer.getQueue.mockReturnValue([]);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(null);
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<NextSong />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("RepeatMode.Off で次の曲を表示しアートワークをプリフェッチする", async () => {
    TrackPlayer.getQueue.mockReturnValue(mockQueue);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Up Next")).toBeTruthy();
      expect(getByText("Second Song")).toBeTruthy();
      expect(getByText("Artist 2")).toBeTruthy();
    });
    expect(mockPrefetch).toHaveBeenCalledWith(["https://example.com/art2.jpg"]);
  });

  it("RepeatMode.Off でキューの最後の曲の場合は何も表示しない", async () => {
    TrackPlayer.getQueue.mockReturnValue(mockQueue);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(1);

    const { queryByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(queryByText("Up Next")).toBeNull();
      expect(queryByText("Second Song")).toBeNull();
    });
  });

  it("RepeatMode.All でキュー末尾のときは先頭の曲を次の曲として表示する", async () => {
    setAudioStoreState({ repeatMode: "all", shuffle: false });
    TrackPlayer.getQueue.mockReturnValue(mockQueue);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(1);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Up Next")).toBeTruthy();
      expect(getByText("Current Song")).toBeTruthy();
      expect(getByText("Artist 1")).toBeTruthy();
    });
  });

  it("RepeatMode.One のときはシャッフル有効でも現在の曲を Repeating として表示する", async () => {
    setAudioStoreState({ repeatMode: "one", shuffle: true });
    TrackPlayer.getQueue.mockReturnValue(mockQueue);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Repeating")).toBeTruthy();
      expect(getByText("Current Song")).toBeTruthy();
    });
  });

  it("シャッフル有効かつ RepeatMode.Off のときは Shuffle Mode を表示する", async () => {
    setAudioStoreState({ repeatMode: "off", shuffle: true });
    TrackPlayer.getQueue.mockReturnValue(mockQueue);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Shuffle Mode")).toBeTruthy();
      expect(getByText("Music will be played randomly")).toBeTruthy();
    });
  });

  it("TrackPlayer 呼び出しで例外が発生してもクラッシュせずエラーログを出力する", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    TrackPlayer.getQueue.mockImplementation(() => {
      throw new Error("Queue error");
    });

    const { queryByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "次の曲の取得中にエラーが発生しました:",
        expect.any(Error),
      );
    });
    expect(queryByText("Up Next")).toBeNull();
    errorSpy.mockRestore();
  });

  it("activeTrack が切り替わったときに次の曲を再取得する", async () => {
    const { useState } = require("react");
    const { act } = require("@testing-library/react-native");
    const threeSongs = [
      ...mockQueue,
      {
        mediaId: "song3",
        title: "Third Song",
        artist: "Artist 3",
        artworkUrl: "https://example.com/art3.jpg",
      },
    ];
    let setMockActiveTrack!: (track: any) => void;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => {
      const [track, setTrack] = useState(threeSongs[0]);
      setMockActiveTrack = setTrack;
      return track;
    });
    TrackPlayer.getQueue.mockReturnValue(threeSongs);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Second Song")).toBeTruthy();
    });

    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(1);
    act(() => {
      setMockActiveTrack(threeSongs[1]);
    });

    await waitFor(() => {
      expect(getByText("Third Song")).toBeTruthy();
    });
  });
});

