import React from "react";
import { render } from "@testing-library/react-native";
import {
  fireGestureHandler,
  getByGestureTestId,
} from "react-native-gesture-handler/jest-utils";
import SongItem from "@/components/item/SongItem";
import Song from "@/types";

// SongItem のタップは GestureDetector(Gesture.Tap) で処理されるため、
// RNGH 公式の jest-utils を使ってタップジェスチャーを発火させる
function fireTapGesture() {
  fireGestureHandler(getByGestureTestId("song-tap-gesture"), []);
}

// モック
jest.mock("expo-router", () => ({
  useRouter: jest.fn(() => ({ push: jest.fn() })),
}));
jest.mock("expo-image", () => ({ Image: "Image" }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("@/components/item/ItemOptionsMenu", () => ({
  __esModule: true,
  default: "ItemOptionsMenu",
  ItemOptionsButton: "ItemOptionsButton",
  ItemOptionsSheet: "ItemOptionsSheet",
}));

describe("SongItem Component", () => {
  const mockSong: Song = {
    id: "s1",
    user_id: "u1",
    title: "Test Song",
    author: "Test Author",
    song_path: "path",
    image_path: "image-path",
    count: "100",
    like_count: "50",
    created_at: "2024-01-01",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("基本情報が表示される", () => {
    const { getByText, queryByTestId } = render(
      <SongItem song={mockSong} onClick={jest.fn()} isOnline={true} />,
    );

    const titleElement = getByText("Test Song");
    expect(titleElement).toBeTruthy();
    expect(titleElement.props.numberOfLines).toBe(1);
    expect(titleElement.props.ellipsizeMode).toBe("tail");
    expect(queryByTestId("marquee-text-container")).toBeNull();
    expect(getByText("Test Author")).toBeTruthy();
    expect(getByText("100")).toBeTruthy();
    expect(getByText("50")).toBeTruthy();
  });

  it("オンライン時: 押下で onClick が呼ばれる", () => {
    const onClickMock = jest.fn();
    render(<SongItem song={mockSong} onClick={onClickMock} isOnline={true} />);

    fireTapGesture();
    expect(onClickMock).toHaveBeenCalledWith(mockSong.id);
  });

  it("オフラインかつ未ダウンロード: 無効化され onClick が呼ばれない", () => {
    const onClickMock = jest.fn();
    const { getByTestId } = render(
      <SongItem
        song={{ ...mockSong, local_song_path: undefined }}
        onClick={onClickMock}
        isOnline={false}
      />,
    );

    const container = getByTestId("song-container");
    fireTapGesture();

    expect(onClickMock).not.toHaveBeenCalled();
    // disabled プロパティが渡されているか
    expect(container.props.accessibilityState.disabled).toBe(true);
  });

  it("オフラインでもダウンロード済みなら有効", () => {
    const onClickMock = jest.fn();
    const { getByTestId } = render(
      <SongItem
        song={{ ...mockSong, local_song_path: "file://local" }}
        onClick={onClickMock}
        isOnline={false}
      />,
    );

    const container = getByTestId("song-container");
    fireTapGesture();

    expect(onClickMock).toHaveBeenCalled();
    expect(container.props.accessibilityState.disabled).toBeFalsy();
  });
});
