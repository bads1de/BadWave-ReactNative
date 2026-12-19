import React, { useEffect } from "react";
import { Modal, Text, View } from "react-native";
import { act, fireEvent, render } from "@testing-library/react-native";
import {
  cancelAnimation,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import BottomSheet from "@/components/common/BottomSheet";

const pendingTimingCallbacks: Array<(finished?: boolean) => void> = [];

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return {
    ...Reanimated,
    withSpring: jest.fn((toValue) => toValue),
    withTiming: jest.fn((toValue, _config, callback) => {
      if (typeof callback === "function") {
        pendingTimingCallbacks.push(callback);
      }
      return toValue;
    }),
    cancelAnimation: jest.fn(),
  };
});

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) =>
    selector({
      colors: {
        background: "#000000",
        border: "#222222",
      },
    }),
  ),
}));

function TrackedChild({
  onMount,
  onUnmount,
}: {
  onMount?: () => void;
  onUnmount?: () => void;
}) {
  useEffect(() => {
    onMount?.();
    return () => {
      onUnmount?.();
    };
  }, [onMount, onUnmount]);

  return (
    <View testID="sheet-content">
      <Text>Sheet Content</Text>
    </View>
  );
}

describe("BottomSheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pendingTimingCallbacks.length = 0;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("初回 visible=false では Modal も中身もマウントしない", () => {
    const onMount = jest.fn();
    const { queryByTestId, UNSAFE_queryAllByType } = render(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        testID="sheet-body"
      >
        <TrackedChild onMount={onMount} />
      </BottomSheet>,
    );

    expect(onMount).not.toHaveBeenCalled();
    expect(queryByTestId("sheet-root")).toBeNull();
    expect(queryByTestId("sheet-body")).toBeNull();
    expect(queryByTestId("sheet-content")).toBeNull();
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(0);
    expect(withTiming).not.toHaveBeenCalled();
    expect(withSpring).not.toHaveBeenCalled();
  });

  it("visible が true になると中身がマウントされ、開きアニメーションが開始される", () => {
    const onMount = jest.fn();
    const { rerender, getByTestId, UNSAFE_queryAllByType } = render(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        testID="sheet-body"
        footer={<Text testID="sheet-footer">Footer</Text>}
      >
        <TrackedChild onMount={onMount} />
      </BottomSheet>,
    );

    rerender(
      <BottomSheet
        visible={true}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        testID="sheet-body"
        footer={<Text testID="sheet-footer">Footer</Text>}
      >
        <TrackedChild onMount={onMount} />
      </BottomSheet>,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(1);
    expect(getByTestId("sheet-root")).toBeTruthy();
    expect(getByTestId("sheet-body")).toBeTruthy();
    expect(getByTestId("sheet-content")).toBeTruthy();
    expect(getByTestId("sheet-footer")).toBeTruthy();
    expect(withTiming).toHaveBeenCalled();
    expect(withSpring).toHaveBeenCalled();
  });

  it("visible が false になっても閉じアニメーション完了前はアンマウントせず、完了後にアンマウントする", () => {
    const onUnmount = jest.fn();
    const { rerender, queryByTestId, UNSAFE_queryAllByType } = render(
      <BottomSheet
        visible={true}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        testID="sheet-body"
      >
        <TrackedChild onUnmount={onUnmount} />
      </BottomSheet>,
    );

    pendingTimingCallbacks.length = 0;

    // 閉じ開始
    rerender(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        testID="sheet-body"
      >
        <TrackedChild onUnmount={onUnmount} />
      </BottomSheet>,
    );

    // 閉じアニメーション中は Modal・中身ともにマウント維持
    expect(queryByTestId("sheet-root")).toBeTruthy();
    expect(queryByTestId("sheet-content")).toBeTruthy();
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(1);
    expect(UNSAFE_queryAllByType(Modal)[0].props.visible).toBe(true);
    expect(onUnmount).not.toHaveBeenCalled();
    expect(pendingTimingCallbacks).toHaveLength(1);

    // 閉じアニメーション完了
    act(() => {
      pendingTimingCallbacks[0](true);
    });

    expect(onUnmount).toHaveBeenCalledTimes(1);
    expect(queryByTestId("sheet-root")).toBeNull();
    expect(queryByTestId("sheet-content")).toBeNull();
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(0);
    expect(cancelAnimation).toHaveBeenCalled();
  });

  it("閉じアニメーションが途中キャンセル（finished=false）された場合はアンマウントしない", () => {
    const onUnmount = jest.fn();
    const { rerender, queryByTestId } = render(
      <BottomSheet visible={true} onClose={jest.fn()} rootTestID="sheet-root">
        <TrackedChild onUnmount={onUnmount} />
      </BottomSheet>,
    );

    pendingTimingCallbacks.length = 0;

    rerender(
      <BottomSheet visible={false} onClose={jest.fn()} rootTestID="sheet-root">
        <TrackedChild onUnmount={onUnmount} />
      </BottomSheet>,
    );

    expect(pendingTimingCallbacks).toHaveLength(1);

    // 中断（例: 途中で再度開かれた）
    act(() => {
      pendingTimingCallbacks[0](false);
    });

    expect(onUnmount).not.toHaveBeenCalled();
    expect(queryByTestId("sheet-root")).toBeTruthy();
  });

  it("閉じアニメーション中に再度 visible=true に戻すとアンマウントされずに開き直す", () => {
    const onMount = jest.fn();
    const onUnmount = jest.fn();
    const { rerender, queryByTestId } = render(
      <BottomSheet visible={true} onClose={jest.fn()} rootTestID="sheet-root">
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    pendingTimingCallbacks.length = 0;

    rerender(
      <BottomSheet visible={false} onClose={jest.fn()} rootTestID="sheet-root">
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    rerender(
      <BottomSheet visible={true} onClose={jest.fn()} rootTestID="sheet-root">
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(onUnmount).not.toHaveBeenCalled();
    expect(queryByTestId("sheet-root")).toBeTruthy();
  });

  it("closeOpacityDuration > closeTranslateDuration のときは長い方の完了コールバックでアンマウントする", () => {
    const { rerender, queryByTestId } = render(
      <BottomSheet
        visible={true}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        animation={{
          closeOpacityDuration: 500,
          closeTranslateDuration: 200,
        }}
      >
        <TrackedChild />
      </BottomSheet>,
    );

    pendingTimingCallbacks.length = 0;
    (withTiming as jest.Mock).mockClear();

    rerender(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        rootTestID="sheet-root"
        animation={{
          closeOpacityDuration: 500,
          closeTranslateDuration: 200,
        }}
      >
        <TrackedChild />
      </BottomSheet>,
    );

    expect(withTiming).toHaveBeenCalledWith(
      0,
      { duration: 500 },
      expect.any(Function),
    );
    expect(pendingTimingCallbacks).toHaveLength(1);

    act(() => {
      pendingTimingCallbacks[0](true);
    });

    expect(queryByTestId("sheet-root")).toBeNull();
  });

  it("animated=false のときも初回 visible=false でマウントせず、閉じた後にアンマウントする", () => {
    jest.useFakeTimers();
    const onMount = jest.fn();
    const onUnmount = jest.fn();

    const { rerender, queryByTestId, UNSAFE_queryAllByType } = render(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        animated={false}
        animationType="slide"
        testID="sheet-body"
      >
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    expect(onMount).not.toHaveBeenCalled();
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(0);

    rerender(
      <BottomSheet
        visible={true}
        onClose={jest.fn()}
        animated={false}
        animationType="slide"
        testID="sheet-body"
      >
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    expect(onMount).toHaveBeenCalledTimes(1);
    expect(queryByTestId("sheet-body")).toBeTruthy();

    rerender(
      <BottomSheet
        visible={false}
        onClose={jest.fn()}
        animated={false}
        animationType="slide"
        testID="sheet-body"
      >
        <TrackedChild onMount={onMount} onUnmount={onUnmount} />
      </BottomSheet>,
    );

    // 閉じアニメ猶予時間はネイティブ Modal が visible=false で保持される
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(1);
    expect(UNSAFE_queryAllByType(Modal)[0].props.visible).toBe(false);

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(onUnmount).toHaveBeenCalledTimes(1);
    expect(UNSAFE_queryAllByType(Modal)).toHaveLength(0);
  });

  it("overlay タップおよび Modal onRequestClose で onClose が呼ばれる", () => {
    const onClose = jest.fn();
    const { getByTestId, UNSAFE_getByType } = render(
      <BottomSheet
        visible={true}
        onClose={onClose}
        overlayTestID="sheet-overlay"
      >
        <TrackedChild />
      </BottomSheet>,
    );

    // overlay の子 Pressable をタップ
    const overlay = getByTestId("sheet-overlay");
    fireEvent.press(overlay.children[0] as any);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent(UNSAFE_getByType(Modal), "requestClose");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
