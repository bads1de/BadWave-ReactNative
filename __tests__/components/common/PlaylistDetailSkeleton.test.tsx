import React from "react";
import { render } from "@testing-library/react-native";
import {
  useSharedValue,
  withRepeat,
  cancelAnimation,
} from "react-native-reanimated";
import PlaylistDetailSkeleton from "@/components/common/PlaylistDetailSkeleton";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    useSharedValue: jest.fn(Reanimated.useSharedValue),
    withRepeat: jest.fn(Reanimated.withRepeat),
    cancelAnimation: jest.fn(Reanimated.cancelAnimation),
  };
});

describe("PlaylistDetailSkeleton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("コンテナがレンダリングされる", () => {
    const { getByTestId } = render(<PlaylistDetailSkeleton />);
    expect(getByTestId("playlist-detail-skeleton")).toBeTruthy();
  });

  it("ヒーローセクションが表示される", () => {
    const { getByTestId } = render(<PlaylistDetailSkeleton />);
    expect(getByTestId("playlist-detail-skeleton-hero")).toBeTruthy();
  });

  it("情報カードセクションが表示される", () => {
    const { getByTestId } = render(<PlaylistDetailSkeleton />);
    expect(getByTestId("playlist-detail-skeleton-info")).toBeTruthy();
  });

  it("デフォルトで曲リストアイテムが表示される", () => {
    const { getAllByTestId } = render(<PlaylistDetailSkeleton />);
    const items = getAllByTestId(/playlist-detail-skeleton-item-/);
    expect(items.length).toBeGreaterThanOrEqual(3);
  });

  it("songCount プロップで曲の件数を変更できる", () => {
    const { getAllByTestId } = render(<PlaylistDetailSkeleton songCount={2} />);
    const items = getAllByTestId(/playlist-detail-skeleton-item-/);
    expect(items).toHaveLength(2);
  });

  it("画面全体でシマーアニメーションを1本のみ駆動し、アンマウント時にクリーンアップする", () => {
    const { unmount } = render(<PlaylistDetailSkeleton />);

    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });
});
