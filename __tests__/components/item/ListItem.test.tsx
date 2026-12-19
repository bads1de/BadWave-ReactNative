import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import ListItem from "@/components/item/ListItem";
import Song from "@/types";

// モック
const mockItemOptionsMenu = jest.fn((_props: any) => null);
const mockItemOptionsButton = jest.fn((props: any) => {
  const React = require("react");
  const { TouchableOpacity } = require("react-native");
  return React.createElement(TouchableOpacity, {
    testID: "item-options-button",
    onPress: props.onPress,
  });
});
jest.mock("@/components/item/ItemOptionsMenu", () => ({
  __esModule: true,
  default: (props: any) => mockItemOptionsMenu(props),
  ItemOptionsButton: (props: any) => mockItemOptionsButton(props),
}));
jest.mock("@expo/vector-icons", () => ({
  Ionicons: "Ionicons",
}));
jest.mock("expo-image", () => ({
  Image: "Image",
}));
jest.mock("expo-linear-gradient", () => ({
  LinearGradient: "LinearGradient",
}));

describe("ListItem Component", () => {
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

  it("楽曲情報が正しく表示される", () => {
    const { getByText } = render(
      <ListItem song={mockSong} onPress={jest.fn()} />,
    );

    expect(getByText("Test Song")).toBeTruthy();
    expect(getByText("Test Author")).toBeTruthy();
    expect(getByText("100")).toBeTruthy();
    expect(getByText("50")).toBeTruthy();
  });

  it("押下時に onPress が呼ばれる", () => {
    const onPressMock = jest.fn();
    const { getByTestId } = render(
      <ListItem song={mockSong} onPress={onPressMock} testID="list-item" />,
    );

    fireEvent.press(getByTestId("list-item"));
    expect(onPressMock).toHaveBeenCalledWith(mockSong);
  });

  it("showStats=false の場合、数値が表示されない", () => {
    const { queryByText } = render(
      <ListItem song={mockSong} onPress={jest.fn()} showStats={false} />,
    );

    expect(queryByText("100")).toBeNull();
    expect(queryByText("50")).toBeNull();
  });

  it("onDelete が未指定の場合、ItemOptionsMenu に undefined が渡される", () => {
    mockItemOptionsMenu.mockClear();
    render(<ListItem song={mockSong} onPress={jest.fn()} />);

    expect(mockItemOptionsMenu).toHaveBeenCalledWith(
      expect.objectContaining({
        onDelete: undefined,
      }),
    );
  });

  it("onDelete が指定された場合、ItemOptionsMenu から song 付きで呼び出せる", () => {
    mockItemOptionsMenu.mockClear();
    const onDeleteMock = jest.fn();
    render(
      <ListItem song={mockSong} onPress={jest.fn()} onDelete={onDeleteMock} />,
    );

    const passedProps = mockItemOptionsMenu.mock.calls[0][0];
    expect(typeof passedProps.onDelete).toBe("function");
    passedProps.onDelete();
    expect(onDeleteMock).toHaveBeenCalledWith(mockSong);
  });

  it("onOpenMenu が指定された場合は ItemOptionsMenu をマウントせず ItemOptionsButton で onOpenMenu(song) を呼ぶ", () => {
    mockItemOptionsMenu.mockClear();
    mockItemOptionsButton.mockClear();
    const onOpenMenu = jest.fn();

    const { getByTestId } = render(
      <ListItem
        song={mockSong}
        onPress={jest.fn()}
        onOpenMenu={onOpenMenu}
      />,
    );

    expect(mockItemOptionsMenu).not.toHaveBeenCalled();
    expect(mockItemOptionsButton).toHaveBeenCalledTimes(1);

    fireEvent.press(getByTestId("item-options-button"));
    expect(onOpenMenu).toHaveBeenCalledWith(mockSong);
  });

  it("memo 比較関数が onOpenMenu の変更を検知して最新ハンドラを呼ぶ", () => {
    const onPress = jest.fn();
    const firstOpenMenu = jest.fn();
    const secondOpenMenu = jest.fn();

    const { rerender, getByTestId } = render(
      <ListItem
        song={mockSong}
        onPress={onPress}
        onOpenMenu={firstOpenMenu}
      />,
    );

    rerender(
      <ListItem
        song={mockSong}
        onPress={onPress}
        onOpenMenu={secondOpenMenu}
      />,
    );

    fireEvent.press(getByTestId("item-options-button"));
    expect(firstOpenMenu).not.toHaveBeenCalled();
    expect(secondOpenMenu).toHaveBeenCalledWith(mockSong);
  });
});
