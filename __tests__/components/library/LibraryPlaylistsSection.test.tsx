import React from "react";
import { render } from "@testing-library/react-native";
import { LibraryPlaylistsSection } from "@/components/library/LibraryPlaylistsSection";

jest.mock("@shopify/flash-list", () => ({
  FlashList: ({ data, renderItem, ...props }: any) => {
    const { View, Text } = require("react-native");
    return (
      <View testID="flash-list">
        {data?.map((item: any, index: number) => (
          <View key={item.id || index}>
            {renderItem({ item, index })}
          </View>
        ))}
      </View>
    );
  },
}));

jest.mock("lucide-react-native", () => ({
  ListMusic: () => null,
}));

const mockPlaylistItem = jest.fn();

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({
    width: 400,
    height: 800,
  }),
}));

jest.mock("@/components/item/PlaylistItem", () => ({
  __esModule: true,
  default: (props: any) => {
    mockPlaylistItem(props);
    const { TouchableOpacity, Text } = require("react-native");
    return (
      <TouchableOpacity
        onPress={() => props.onPress(props.playlist)}
        testID="playlist-item"
      >
        <Text>{props.playlist.title}</Text>
      </TouchableOpacity>
    );
  },
}));

jest.mock("@/components/library/LibraryEmptyState", () => ({
  LibraryEmptyState: ({ title, subtitle }: any) => {
    const { View, Text } = require("react-native");
    return (
      <View testID="empty-state">
        <Text>{title}</Text>
        <Text>{subtitle}</Text>
      </View>
    );
  },
}));

jest.mock("@/constants/theme", () => ({
  COLORS: {
    primary: "#FF0000",
  },
}));

describe("LibraryPlaylistsSection", () => {
  const mockPlaylists = [
    { id: "1", title: "Playlist 1", user_id: "user1" },
    { id: "2", title: "Playlist 2", user_id: "user1" },
  ] as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should render empty state when no playlists", () => {
    const { getByTestId, getByText } = render(
      <LibraryPlaylistsSection playlists={[]} onPlaylistPress={jest.fn()} />
    );

    expect(getByTestId("empty-state")).toBeTruthy();
    expect(getByText("Blank Canvas")).toBeTruthy();
  });

  it("should render playlists when provided", () => {
    const { getByTestId, getByText } = render(
      <LibraryPlaylistsSection
        playlists={mockPlaylists}
        onPlaylistPress={jest.fn()}
      />
    );

    expect(getByTestId("flash-list")).toBeTruthy();
    expect(getByText("Playlist 1")).toBeTruthy();
    expect(getByText("Playlist 2")).toBeTruthy();
  });

  it("親側で算出したカード幅 width を各 PlaylistItem へ渡す", () => {
    render(
      <LibraryPlaylistsSection
        playlists={mockPlaylists}
        onPlaylistPress={jest.fn()}
      />,
    );

    const expectedWidth = (400 - 64) / 2;
    expect(mockPlaylistItem).toHaveBeenCalledTimes(2);
    expect(mockPlaylistItem).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        playlist: mockPlaylists[0],
        width: expectedWidth,
      }),
    );
    expect(mockPlaylistItem).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        playlist: mockPlaylists[1],
        width: expectedWidth,
      }),
    );
  });
});
