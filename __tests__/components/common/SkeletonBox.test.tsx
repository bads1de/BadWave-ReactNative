import React from "react";
import { render } from "@testing-library/react-native";
import {
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import SkeletonBox, { SkeletonGroup } from "@/components/common/SkeletonBox";

// react-native-reanimated をモック
jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    useSharedValue: jest.fn(Reanimated.useSharedValue),
    withRepeat: jest.fn(Reanimated.withRepeat),
    withTiming: jest.fn(Reanimated.withTiming),
    cancelAnimation: jest.fn(Reanimated.cancelAnimation),
  };
});

describe("SkeletonBox", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("デフォルトの testID でレンダリングされる", () => {
    const { getByTestId } = render(<SkeletonBox height={40} />);
    expect(getByTestId("skeleton-box")).toBeTruthy();
  });

  it("カスタム testID でレンダリングされる", () => {
    const { getByTestId } = render(
      <SkeletonBox height={40} testID="my-skeleton" />,
    );
    expect(getByTestId("my-skeleton")).toBeTruthy();
  });

  it("width と height が props として渡される", () => {
    const { getByTestId } = render(
      <SkeletonBox width={120} height={60} testID="sized-skeleton" />,
    );
    const box = getByTestId("sized-skeleton");
    expect(box.props.style).toBeDefined();
  });

  it("単体利用時はアニメーションを1本起動し、アンマウント時に cancelAnimation でクリーンアップする", () => {
    const { unmount } = render(<SkeletonBox height={40} />);

    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);
    expect(withTiming).toHaveBeenCalledTimes(1);
    expect(cancelAnimation).not.toHaveBeenCalled();

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });

  it("SkeletonGroup 配下の複数 SkeletonBox は親の単一アニメーションのみを共有する", () => {
    const { getAllByTestId, unmount } = render(
      <SkeletonGroup>
        <SkeletonBox height={20} />
        <SkeletonBox height={30} />
        <SkeletonBox height={40} />
        <SkeletonBox height={50} />
        <SkeletonBox height={60} />
      </SkeletonGroup>,
    );

    expect(getAllByTestId("skeleton-box")).toHaveLength(5);
    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);
    expect(withTiming).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });

  it("ネストした SkeletonGroup でもアニメーションは重複起動しない", () => {
    const { getAllByTestId, unmount } = render(
      <SkeletonGroup>
        <SkeletonBox height={20} />
        <SkeletonGroup>
          <SkeletonBox height={30} />
          <SkeletonBox height={40} />
        </SkeletonGroup>
      </SkeletonGroup>,
    );

    expect(getAllByTestId("skeleton-box")).toHaveLength(3);
    expect(useSharedValue).toHaveBeenCalledTimes(1);
    expect(withRepeat).toHaveBeenCalledTimes(1);

    unmount();

    expect(cancelAnimation).toHaveBeenCalledTimes(1);
  });
});
