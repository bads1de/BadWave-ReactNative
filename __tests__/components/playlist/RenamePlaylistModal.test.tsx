import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import { RenamePlaylistModal } from "@/components/playlist/RenamePlaylistModal";

jest.mock("lucide-react-native", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    X: (props: Record<string, unknown>) =>
      React.createElement(View, { testID: "close-icon", ...props }),
  };
});

describe("RenamePlaylistModal", () => {
  const defaultProps = {
    visible: true,
    currentTitle: "Original Playlist",
    onClose: jest.fn(),
    onSave: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("visible=false のときはモーダル内容を描画しない", () => {
    const { queryByTestId } = render(
      <RenamePlaylistModal {...defaultProps} visible={false} />,
    );

    expect(queryByTestId("rename-modal")).toBeNull();
  });

  it("visible=true のとき currentTitle で入力欄が初期化され、編集して保存できる", () => {
    const onSave = jest.fn();
    const { getByPlaceholderText, getByText } = render(
      <RenamePlaylistModal {...defaultProps} onSave={onSave} />,
    );

    const input = getByPlaceholderText("Enter new title");
    expect(input.props.value).toBe("Original Playlist");

    fireEvent.changeText(input, "Updated Playlist");
    fireEvent.press(getByText("Update Name"));

    expect(onSave).toHaveBeenCalledWith("Updated Playlist");
  });

  it("閉じた後に currentTitle が更新されて再度開くと最新の currentTitle で初期化される", () => {
    const { rerender, getByPlaceholderText } = render(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="First Title"
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe(
      "First Title",
    );

    // 閉じてタイトル更新（親ヘッダーが再マウントされないケースを再現）
    rerender(
      <RenamePlaylistModal
        {...defaultProps}
        visible={false}
        currentTitle="Second Title"
      />,
    );

    // 再度開く
    rerender(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="Second Title"
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe(
      "Second Title",
    );
  });

  it("編集途中でキャンセルして再度開くと未保存の編集が破棄され最新の currentTitle に戻る", () => {
    const { rerender, getByPlaceholderText } = render(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="Saved Title"
      />,
    );

    const input = getByPlaceholderText("Enter new title");
    fireEvent.changeText(input, "Unsaved Draft");
    expect(input.props.value).toBe("Unsaved Draft");

    // 閉じて再度開く
    rerender(
      <RenamePlaylistModal
        {...defaultProps}
        visible={false}
        currentTitle="Saved Title"
      />,
    );
    rerender(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="Saved Title"
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe(
      "Saved Title",
    );
  });

  it("visible=true のまま currentTitle が変化した場合も最新の値に同期される", () => {
    const { rerender, getByPlaceholderText } = render(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="Playlist A"
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe(
      "Playlist A",
    );

    rerender(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle="Playlist B"
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe(
      "Playlist B",
    );
  });

  it("currentTitle が undefined の場合は空文字で初期化される", () => {
    const { getByPlaceholderText } = render(
      <RenamePlaylistModal
        {...defaultProps}
        visible={true}
        currentTitle={undefined}
      />,
    );

    expect(getByPlaceholderText("Enter new title").props.value).toBe("");
  });

  it("閉じるボタン押下で onClose が呼ばれる", () => {
    const onClose = jest.fn();
    const { getByTestId } = render(
      <RenamePlaylistModal {...defaultProps} onClose={onClose} />,
    );

    fireEvent.press(getByTestId("close-icon"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
