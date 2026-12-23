import React from "react";
import { render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NextSong from "@/components/player/NextSong";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";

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

jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn(),
}));

jest.mock("@/components/common/MarqueeText", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    __esModule: true,
    default: ({ text }: { text: string }) =>
      React.createElement(Text, null, text),
  };
});

const { useAudioStore } = require("@/hooks/stores/useAudioStore");
const TrackPlayer = require("@rntp/player");

describe("NextSong", () => {
  let queryClient: QueryClient;

  const mockQueue = [
    {
      mediaId: "song1",
      url: "/mock/song1.mp3",
      title: "Current Song",
      artist: "Artist 1",
      artworkUrl: "https://example.com/art1.jpg",
    },
    {
      mediaId: "song2",
      url: "/mock/song2.mp3",
      title: "Second Song",
      artist: "Artist 2",
      artworkUrl: "https://example.com/art2.jpg",
    },
  ];

  const setAudioStoreState = (state: {
    repeatMode: string;
    shuffle: boolean;
  }) => {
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
    useQueueStore.setState({
      isShuffleEnabled: false,
      originalQueue: [],
      queue: [],
      songMap: {},
      lastProcessedTrackId: null,
      currentSongId: null,
      context: { type: null },
    });
    setAudioStoreState({ repeatMode: "off", shuffle: false });
    TrackPlayer.useActiveMediaItem.mockReturnValue(mockQueue[0]);
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing and never calls synchronous TrackPlayer.getQueue()", () => {
    useQueueStore.setState({ queue: mockQueue });
    const { UNSAFE_root } = render(<NextSong />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
    expect(TrackPlayer.getQueue).not.toHaveBeenCalled();
  });

  it("同一 mediaId が複数あるキューでも activeIndexHint で次の曲を正しく解決する", async () => {
    const dupQueue = [mockQueue[0], mockQueue[1], mockQueue[0]];
    useQueueStore.setState({ queue: dupQueue });
    TrackPlayer.useActiveMediaItem.mockReturnValue(mockQueue[0]);
    TrackPlayer.getActiveMediaItemIndex.mockReturnValue(2);

    const { queryByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      // インデックス 2 は末尾なので RepeatMode.Off では次の曲なし
      expect(queryByText("Up Next")).toBeNull();
    });
    expect(TrackPlayer.getQueue).not.toHaveBeenCalled();
  });

  it("RepeatMode.Off で次の曲を表示しアートワークをプリフェッチする", async () => {
    useQueueStore.setState({ queue: mockQueue });

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Up Next")).toBeTruthy();
      expect(getByText("Second Song")).toBeTruthy();
      expect(getByText("Artist 2")).toBeTruthy();
    });
    expect(mockPrefetch).toHaveBeenCalledWith(["https://example.com/art2.jpg"]);
    expect(TrackPlayer.getQueue).not.toHaveBeenCalled();
  });

  it("RepeatMode.Off でキューの最後の曲の場合は何も表示しない", async () => {
    useQueueStore.setState({ queue: mockQueue });
    TrackPlayer.useActiveMediaItem.mockReturnValue(mockQueue[1]);

    const { queryByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(queryByText("Up Next")).toBeNull();
      expect(queryByText("Second Song")).toBeNull();
    });
  });

  it("RepeatMode.All でキュー末尾のときは先頭の曲を次の曲として表示する", async () => {
    setAudioStoreState({ repeatMode: "all", shuffle: false });
    useQueueStore.setState({ queue: mockQueue });
    TrackPlayer.useActiveMediaItem.mockReturnValue(mockQueue[1]);

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Up Next")).toBeTruthy();
      expect(getByText("Current Song")).toBeTruthy();
      expect(getByText("Artist 1")).toBeTruthy();
    });
  });

  it("RepeatMode.One のときはシャッフル有効でも現在の曲を Repeating として表示する", async () => {
    setAudioStoreState({ repeatMode: "one", shuffle: true });
    useQueueStore.setState({ queue: mockQueue });

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Repeating")).toBeTruthy();
      expect(getByText("Current Song")).toBeTruthy();
    });
  });

  it("シャッフル有効かつ RepeatMode.Off のときは Shuffle Mode を表示する", async () => {
    setAudioStoreState({ repeatMode: "off", shuffle: true });
    useQueueStore.setState({ queue: mockQueue });

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Shuffle Mode")).toBeTruthy();
      expect(getByText("Music will be played randomly")).toBeTruthy();
    });
  });

  it("activeTrack が切り替わったときに次の曲を再計算する", async () => {
    const { useState } = require("react");
    const { act } = require("@testing-library/react-native");
    const threeSongs = [
      ...mockQueue,
      {
        mediaId: "song3",
        url: "/mock/song3.mp3",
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
    useQueueStore.setState({ queue: threeSongs });

    const { getByText } = render(<NextSong />, { wrapper });

    await waitFor(() => {
      expect(getByText("Second Song")).toBeTruthy();
    });

    act(() => {
      setMockActiveTrack(threeSongs[1]);
    });

    await waitFor(() => {
      expect(getByText("Third Song")).toBeTruthy();
    });
  });
});
