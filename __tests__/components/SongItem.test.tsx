import React from "react";
import { StyleSheet } from "react-native";
import { render, fireEvent, within } from "@testing-library/react-native";
import {
  fireGestureHandler,
  getByGestureTestId,
} from "react-native-gesture-handler/jest-utils";

// インポート
import SongItem from "@/components/item/SongItem";
import { FONTS } from "@/constants/theme";
import { useRouter } from "expo-router";

// SongItem のタップは GestureDetector(Gesture.Tap) で処理されるため、
// RNGH 公式の jest-utils を使ってタップジェスチャーを発火させる
function fireTapGesture() {
  fireGestureHandler(getByGestureTestId("song-tap-gesture"), []);
}

// モックの設定
jest.mock("expo-router", () => ({
  useRouter: jest.fn().mockReturnValue({
    push: jest.fn(),
  }),
}));

jest.mock("expo-image", () => ({
  Image: "Image",
}));


jest.mock("expo-linear-gradient", () => ({
  LinearGradient: "LinearGradient",
}));

jest.mock("@/components/item/ItemOptionsMenu", () => {
  const { View } = require("react-native");
  const MockMenu = (props: any) => <View testID="item-options-menu" />;
  const MockMenuButton = (props: any) => (
    <View testID={props.testID || "menu-button"} />
  );

  return {
    __esModule: true,
    default: MockMenu,
    ItemOptionsButton: MockMenuButton,
    ItemOptionsSheet: () => null,
  };
});

describe("SongItem", () => {
  // テスト用のモックデータ
  const mockSong = {
    id: "song1",
    user_id: "user1",
    title: "テスト曲",
    author: "テストアーティスト",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    count: "100",
    like_count: "50",
    created_at: "2023-01-01",
  };

  // モックルーターの設定
  const mockPush = jest.fn();
  const mockRouter = { push: mockPush };

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue(mockRouter);
  });

  it("正しく曲情報を表示する", () => {
    const mockOnClick = jest.fn();
    const { getByText } = render(
      <SongItem song={mockSong} onClick={mockOnClick} isOnline={true} />
    );

    expect(getByText("テスト曲")).toBeTruthy();
    expect(getByText("テストアーティスト")).toBeTruthy();
    expect(getByText("100")).toBeTruthy();
    expect(getByText("50")).toBeTruthy();
  });

  it("曲をクリックすると適切な関数が呼ばれる", () => {
    const mockOnClick = jest.fn();
    render(
      <SongItem song={mockSong} onClick={mockOnClick} isOnline={true} />
    );

    // 曲のタップジェスチャーを発火
    fireTapGesture();

    expect(mockOnClick).toHaveBeenCalledWith(mockSong.id);
  });

  it("タイトルをクリックするとルーターのpushが呼ばれる", () => {
    const mockOnClick = jest.fn();
    const { getByTestId } = render(
      <SongItem song={mockSong} onClick={mockOnClick} isOnline={true} />
    );

    // タイトルをクリック
    fireEvent.press(getByTestId("song-title-button"));

    expect(mockPush).toHaveBeenCalledWith({
      pathname: `/song/[songId]`,
      params: { songId: mockSong.id },
    });
  });

  it("dynamicSizeがtrueの場合、サイズが動的に計算される", () => {
    const mockOnClick = jest.fn();
    const { getByText } = render(
      <SongItem
        song={mockSong}
        onClick={mockOnClick}
        dynamicSize={true}
        isOnline={true}
      />
    );

    // コンポーネントが正しくレンダリングされていることを確認
    expect(getByText("テスト曲")).toBeTruthy();
  });

  it("SongItemがレンダリングされる", () => {
    const mockOnClick = jest.fn();
    const { getByText } = render(
      <SongItem song={mockSong} onClick={mockOnClick} isOnline={true} />
    );

    // コンポーネントが正しくレンダリングされていることを確認
    expect(getByText("テスト曲")).toBeTruthy();
  });

  it("長いタイトルでも MarqueeText を使わず numberOfLines={1}・ellipsizeMode='tail' の標準 Text で表示される", () => {
    const longTitle = "とても長いテスト曲タイトルで省略表示されるべき曲名";
    const { getByText, queryByTestId } = render(
      <SongItem
        song={{ ...mockSong, title: longTitle }}
        onClick={jest.fn()}
        isOnline={true}
      />
    );

    expect(queryByTestId("marquee-text-container")).toBeNull();
    const titleElement = getByText(longTitle);
    expect(titleElement.props.numberOfLines).toBe(1);
    expect(titleElement.props.ellipsizeMode).toBe("tail");
    expect(StyleSheet.flatten(titleElement.props.style)).toMatchObject({
      color: "#fff",
      fontSize: 15,
      fontFamily: FONTS.body,
      fontWeight: "bold",
      marginBottom: 2,
    });
  });

  it("フッター（再生数・いいね数・DLアイコン）が絶対配置の textOverlay 内に配置され見切れない", () => {
    const { getByTestId } = render(
      <SongItem song={mockSong} onClick={jest.fn()} isOnline={true} />
    );

    const textOverlay = getByTestId("song-title-button");
    expect(within(textOverlay).getByText("100")).toBeTruthy();
    expect(within(textOverlay).getByText("50")).toBeTruthy();
    expect(within(textOverlay).getByTestId("download-status-icon")).toBeTruthy();
  });
});

