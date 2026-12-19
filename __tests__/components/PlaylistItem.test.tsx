import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import { withSpring, withTiming } from "react-native-reanimated";
import PlaylistItem from "@/components/item/PlaylistItem";
import { SPRING_CONFIG } from "@/constants";

// モックの設定
jest.mock("expo-image", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Image: (props: any) =>
      React.createElement(View, { testID: "playlist-image", ...props }),
  };
});

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: "LinearGradient",
}));

// useWindowDimensions のモック
const mockUseWindowDimensions = jest.fn(() => ({
  width: 400,
  height: 800,
}));
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => mockUseWindowDimensions(),
}));

describe("PlaylistItem", () => {
  // テスト用のモックデータ
  const mockPlaylist = {
    id: "playlist1",
    user_id: "user1",
    title: "テストプレイリスト",
    image_path: "https://example.com/image.jpg",
    is_public: true,
    created_at: "2023-01-01",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("正しくプレイリスト情報を表示する", () => {
    const mockOnPress = jest.fn();
    const { getByText } = render(
      <PlaylistItem playlist={mockPlaylist} onPress={mockOnPress} />,
    );

    expect(getByText("テストプレイリスト")).toBeTruthy();
  });

  it("プレイリストをクリックすると適切な関数が呼ばれる", () => {
    const mockOnPress = jest.fn();
    const { getByTestId } = render(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        testID="playlist-item"
      />,
    );

    fireEvent.press(getByTestId("playlist-item"));

    expect(mockOnPress).toHaveBeenCalledWith(mockPlaylist);
  });

  it("pressIn / pressOut で Reanimated スプリングアニメーションが発火する", () => {
    const mockOnPress = jest.fn();
    const { getByTestId } = render(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        testID="playlist-item"
      />,
    );

    fireEvent(getByTestId("playlist-item"), "pressIn");
    expect(withSpring).toHaveBeenCalledWith(0.97, SPRING_CONFIG.default);

    fireEvent(getByTestId("playlist-item"), "pressOut");
    expect(withSpring).toHaveBeenCalledWith(1, SPRING_CONFIG.bouncy);
  });

  it("二重フェードを廃止し、expo-image ネイティブ transition のみで描画する（onLoad 不要・opacity=0 不可視バグなし）", () => {
    const mockOnPress = jest.fn();
    const { getByTestId } = render(
      <PlaylistItem playlist={mockPlaylist} onPress={mockOnPress} />,
    );

    const image = getByTestId("playlist-image");
    expect(image.props.transition).toBeGreaterThan(0);
    expect(image.props.cachePolicy).toBe("memory-disk");
    expect(image.props.recyclingKey).toBe(String(mockPlaylist.id));
    expect(image.props.onLoad).toBeUndefined();
    expect(withTiming).not.toHaveBeenCalled();
  });

  it("width props 未指定時は後方互換フォールバックとして useWindowDimensions から幅と高さを算出する", () => {
    const mockOnPress = jest.fn();
    const { getByTestId } = render(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        testID="playlist-item"
      />,
    );

    expect(mockUseWindowDimensions).toHaveBeenCalled();
    const expectedWidth = (400 - 64) / 2;
    const touchable = getByTestId("playlist-item");
    expect(touchable.props.style).toEqual(
      expect.objectContaining({ height: expectedWidth * 1.4 }),
    );
  });

  it("width props 指定時は useWindowDimensions を呼ばず指定幅と比率 1.4 の高さを使用する", () => {
    const mockOnPress = jest.fn();
    const { getByTestId } = render(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        width={180}
        testID="playlist-item"
      />,
    );

    expect(mockUseWindowDimensions).not.toHaveBeenCalled();
    const touchable = getByTestId("playlist-item");
    expect(touchable.props.style).toEqual(
      expect.objectContaining({ height: 180 * 1.4 }),
    );
  });

  it("width props が変更されると memo を通過して新しい高さへ更新される", () => {
    const mockOnPress = jest.fn();
    const { rerender, getByTestId } = render(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        width={150}
        testID="playlist-item"
      />,
    );

    expect(getByTestId("playlist-item").props.style).toEqual(
      expect.objectContaining({ height: 150 * 1.4 }),
    );

    rerender(
      <PlaylistItem
        playlist={mockPlaylist}
        onPress={mockOnPress}
        width={200}
        testID="playlist-item"
      />,
    );

    expect(getByTestId("playlist-item").props.style).toEqual(
      expect.objectContaining({ height: 200 * 1.4 }),
    );
  });

  it("画像パスがない場合でも onLoad 待ちで不可視にならずタイトルが表示される", () => {
    const mockOnPress = jest.fn();
    const playlistWithoutImage = {
      ...mockPlaylist,
      image_path: undefined,
    };

    const { getByText, getByTestId } = render(
      <PlaylistItem playlist={playlistWithoutImage} onPress={mockOnPress} />,
    );

    expect(getByText("テストプレイリスト")).toBeTruthy();
    expect(getByTestId("playlist-image").props.onLoad).toBeUndefined();
    expect(withTiming).not.toHaveBeenCalled();
  });
});
