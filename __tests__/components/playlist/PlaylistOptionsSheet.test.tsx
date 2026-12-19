import React from "react";
import { render } from "@testing-library/react-native";
import PlaylistOptionsSheet from "@/components/playlist/PlaylistOptionsSheet";
import Song from "@/types";

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MockIcon = (props: any) => React.createElement(View, props);

  return {
    Settings2: MockIcon,
    Edit3: MockIcon,
    Globe: MockIcon,
    Lock: MockIcon,
    Trash2: MockIcon,
    Download: MockIcon,
    Check: MockIcon,
  };
});

jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Image: (props: any) =>
      React.createElement(View, { testID: "playlist-options-image", ...props }),
  };
});

jest.mock("@/components/common/BottomSheet", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: ({ visible, children, footer }: any) =>
      visible
        ? React.createElement(
            View,
            { testID: "mock-bottom-sheet" },
            children,
            footer,
          )
        : null,
  };
});

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) =>
    selector({
      colors: {
        text: "#ffffff",
        subText: "#999999",
        background: "#000000",
        border: "#222222",
        error: "#ff4444",
        success: "#22c55e",
        card: "#111111",
        primary: "#7c3aed",
      },
    }),
  ),
}));

describe("PlaylistOptionsSheet", () => {
  const mockSongs: Song[] = [
    {
      id: "song-101",
      user_id: "user-1",
      title: "Track One",
      author: "Artist One",
      song_path: "https://example.com/1.mp3",
      image_path: "https://example.com/1.jpg",
      count: "10",
      like_count: "3",
      created_at: "2024-01-01",
    },
  ];

  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    currentTitle: "Chill Vibes",
    songs: mockSongs,
    isOwner: true,
    isPublic: false,
    isOnline: true,
    allDownloaded: false,
    downloadedCount: 0,
    onEditName: jest.fn(),
    onTogglePublic: jest.fn(),
    onRequestDelete: jest.fn(),
    onBulkDownload: jest.fn(),
    onBulkDelete: jest.fn(),
  };

  it("先頭曲のカバー expo-image に recyclingKey と cachePolicy='memory-disk' を設定する", () => {
    const { getByTestId, getByText } = render(
      <PlaylistOptionsSheet {...defaultProps} />,
    );

    expect(getByText("Chill Vibes")).toBeTruthy();
    expect(getByText("Playlist • 1 tracks")).toBeTruthy();

    const image = getByTestId("playlist-options-image");
    expect(image.props.source).toEqual({ uri: mockSongs[0].image_path });
    expect(image.props.cachePolicy).toBe("memory-disk");
    expect(image.props.recyclingKey).toBe(mockSongs[0].id);
  });

  it("曲が空の場合は expo-image を描画せずプレースホルダーを表示する", () => {
    const { queryByTestId, getByText } = render(
      <PlaylistOptionsSheet {...defaultProps} songs={[]} />,
    );

    expect(queryByTestId("playlist-options-image")).toBeNull();
    expect(getByText("Playlist • 0 tracks")).toBeTruthy();
  });
});
