import React from "react";
import { render } from "@testing-library/react-native";
import {
  useSharedValue,
  withRepeat,
  cancelAnimation,
} from "react-native-reanimated";
import HomeSkeleton from "@/components/common/HomeSkeleton";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    useSharedValue: jest.fn(Reanimated.useSharedValue),
    withRepeat: jest.fn(Reanimated.withRepeat),
    cancelAnimation: jest.fn(Reanimated.cancelAnimation),
  };
});

describe("HomeSkeleton", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("home-skeleton コンテナがレンダリングされる", () => {
    const { getByTestId } = render(<HomeSkeleton />);
    expect(getByTestId("home-skeleton")).toBeTruthy();
  });

  it("複数の skeleton-card が表示される", () => {
    const { getAllByTestId } = render(<HomeSkeleton />);
    // SectionSkeleton は 3 つあり、各セクションに count 個のカードが含まれる
    const cards = getAllByTestId(/skeleton-card-/);
    expect(cards.length).toBeGreaterThanOrEqual(3);
  });

  it("画面全体でシマーアニメーションを1本のみ駆動し、アンマウント時にクリーンアップする", () => {
    const { unmount } = render(<HomeSkeleton />);

    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });
});
