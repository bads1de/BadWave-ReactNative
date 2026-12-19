import React from "react";
import { render } from "@testing-library/react-native";
import ItemOptionsModal from "@/components/item/ItemOptionsModal";
import Song from "@/types";

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  const MockIcon = (props: any) => React.createElement(View, props);

  return {
    Heart: MockIcon,
    PlusCircle: MockIcon,
    Download: MockIcon,
    Trash2: MockIcon,
    CloudOff: MockIcon,
  };
});

jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Image: (props: any) =>
      React.createElement(View, { testID: "item-options-image", ...props }),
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

jest.mock("@/hooks/downloads/useDownloadStatus", () => ({
  useDownloadStatus: jest.fn(() => ({ data: false })),
  useDownloadSong: jest.fn(() => ({ mutate: jest.fn(), isPending: false })),
  useDeleteDownloadedSong: jest.fn(() => ({
    mutate: jest.fn(),
    isPending: false,
  })),
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(() => ({ isOnline: true })),
}));

jest.mock("@/hooks/data/useLikeStatus", () => ({
  useLikeStatus: jest.fn(() => ({ isLiked: false })),
}));

jest.mock("@/hooks/mutations/useLikeMutation", () => ({
  useLikeMutation: jest.fn(() => ({ mutate: jest.fn(), isPending: false })),
}));

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(() => ({ session: { user: { id: "user-1" } } })),
}));

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) =>
    selector({
      colors: {
        text: "#ffffff",
        subText: "#999999",
        background: "#000000",
        border: "#222222",
        error: "#ff4444",
        card: "#111111",
        primary: "#00ffaa",
      },
    }),
  ),
}));

jest.mock("@/components/playlist/AddPlaylist", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});

jest.mock("react-native-toast-message", () => ({
  __esModule: true,
  default: { show: jest.fn() },
}));

describe("ItemOptionsModal", () => {
  const mockSong: Song = {
    id: "song-42",
    user_id: "user-1",
    title: "Midnight Groove",
    author: "Synth Artist",
    song_path: "https://example.com/song.mp3",
    image_path: "https://example.com/cover-42.jpg",
    count: "10",
    like_count: "5",
    created_at: "2024-01-01",
  };

  it("ヘッダー expo-image に recyclingKey と cachePolicy='memory-disk' を設定する", () => {
    const { getByTestId, getByText } = render(
      <ItemOptionsModal
        song={mockSong}
        modalVisible={true}
        handleCloseModal={jest.fn()}
      />,
    );

    expect(getByText("Midnight Groove")).toBeTruthy();
    const image = getByTestId("item-options-image");
    expect(image.props.source).toEqual({ uri: mockSong.image_path });
    expect(image.props.cachePolicy).toBe("memory-disk");
    expect(image.props.recyclingKey).toBe(mockSong.id);
  });

  it("別の曲に切り替わると recyclingKey も更新される", () => {
    const nextSong: Song = {
      ...mockSong,
      id: "song-99",
      title: "Neon Dreams",
      image_path: "https://example.com/cover-99.jpg",
    };

    const { getByTestId, rerender } = render(
      <ItemOptionsModal
        song={mockSong}
        modalVisible={true}
        handleCloseModal={jest.fn()}
      />,
    );

    expect(getByTestId("item-options-image").props.recyclingKey).toBe("song-42");

    rerender(
      <ItemOptionsModal
        song={nextSong}
        modalVisible={true}
        handleCloseModal={jest.fn()}
      />,
    );

    const updatedImage = getByTestId("item-options-image");
    expect(updatedImage.props.recyclingKey).toBe("song-99");
    expect(updatedImage.props.cachePolicy).toBe("memory-disk");
  });
});
