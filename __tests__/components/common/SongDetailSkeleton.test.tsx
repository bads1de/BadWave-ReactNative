import React from "react";
import { render } from "@testing-library/react-native";
import {
  useSharedValue,
  withRepeat,
  cancelAnimation,
} from "react-native-reanimated";
import SongDetailSkeleton from "@/components/common/SongDetailSkeleton";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    useSharedValue: jest.fn(Reanimated.useSharedValue),
    withRepeat: jest.fn(Reanimated.withRepeat),
    cancelAnimation: jest.fn(Reanimated.cancelAnimation),
  };
});

describe("SongDetailSkeleton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("コンテナがレンダリングされる", () => {
    const { getByTestId } = render(<SongDetailSkeleton />);
    expect(getByTestId("song-detail-skeleton")).toBeTruthy();
  });

  it("ヒーロー画像エリアが表示される", () => {
    const { getByTestId } = render(<SongDetailSkeleton />);
    expect(getByTestId("song-detail-skeleton-hero")).toBeTruthy();
  });

  it("タイトルエリアが表示される", () => {
    const { getByTestId } = render(<SongDetailSkeleton />);
    expect(getByTestId("song-detail-skeleton-title")).toBeTruthy();
  });

  it("メタ情報エリアが表示される", () => {
    const { getByTestId } = render(<SongDetailSkeleton />);
    expect(getByTestId("song-detail-skeleton-meta")).toBeTruthy();
  });

  it("歌詞エリアが表示される", () => {
    const { getByTestId } = render(<SongDetailSkeleton />);
    expect(getByTestId("song-detail-skeleton-lyrics")).toBeTruthy();
  });

  it("画面全体でシマーアニメーションを1本のみ駆動し、アンマウント時にクリーンアップする", () => {
    const { unmount } = render(<SongDetailSkeleton />);

    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });
});
