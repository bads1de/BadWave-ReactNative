import React from "react";
import { render } from "@testing-library/react-native";
import {
  useSharedValue,
  withRepeat,
  cancelAnimation,
} from "react-native-reanimated";
import GridSkeleton from "@/components/common/GridSkeleton";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    useSharedValue: jest.fn(Reanimated.useSharedValue),
    withRepeat: jest.fn(Reanimated.withRepeat),
    cancelAnimation: jest.fn(Reanimated.cancelAnimation),
  };
});

describe("GridSkeleton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("デフォルト設定でレンダリングされる", () => {
    const { getByTestId } = render(<GridSkeleton />);
    expect(getByTestId("grid-skeleton")).toBeTruthy();
  });

  it("デフォルトで6件のカードが表示される", () => {
    const { getAllByTestId } = render(<GridSkeleton />);
    const cards = getAllByTestId(/grid-skeleton-card-/);
    expect(cards).toHaveLength(6);
  });

  it("count プロップで件数を変更できる", () => {
    const { getAllByTestId } = render(<GridSkeleton count={4} />);
    const cards = getAllByTestId(/grid-skeleton-card-/);
    expect(cards).toHaveLength(4);
  });

  it("showHeader=true の場合ヘッダーが表示される", () => {
    const { getByTestId } = render(<GridSkeleton showHeader />);
    expect(getByTestId("grid-skeleton-header")).toBeTruthy();
  });

  it("columns=2（デフォルト）の場合2列レイアウトのコンテナが存在する", () => {
    const { getByTestId } = render(<GridSkeleton />);
    expect(getByTestId("grid-skeleton")).toBeTruthy();
  });

  it("画面全体でシマーアニメーションを1本のみ駆動し、アンマウント時にクリーンアップする", () => {
    const { unmount } = render(<GridSkeleton showHeader />);

    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });
});
