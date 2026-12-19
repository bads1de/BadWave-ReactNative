import React from "react";
import { render, act } from "@testing-library/react-native";
import SpotlightList from "@/components/spotlights/SpotlightList";
import { useSpotlightStore } from "@/hooks/stores/useSpotlightStore";
import { Spotlight } from "@/types";

let capturedFlashListProps: any = null;

// Mock FlashList to use FlatList for tests while capturing props
jest.mock("@shopify/flash-list", () => {
  const React = require("react");
  const { FlatList } = require("react-native");
  return {
    FlashList: (props: any) => {
      capturedFlashListProps = props;
      return React.createElement(FlatList, props);
    },
  };
});

// Mock SpotlightItem to check props
jest.mock("@/components/spotlights/SpotlightItem", () => {
  const { View, Text } = require("react-native");
  const { useSpotlightStore } = require("@/hooks/stores/useSpotlightStore");
  return function MockSpotlightItem({
    item,
    index,
  }: {
    item: any;
    index: number;
  }) {
    const visibleIndex = useSpotlightStore((state: any) => state.visibleIndex);
    const isVisible = visibleIndex === index;
    return (
      <View testID={`spotlight-item-${item.id}`}>
        <Text>{item.title}</Text>
        <Text testID={`is-visible-${item.id}`}>{isVisible.toString()}</Text>
      </View>
    );
  };
});

// Mock useBottomTabBarHeight (SDK 56 以降は expo-router/js-tabs 経由)
jest.mock("expo-router/js-tabs", () => ({
  useBottomTabBarHeight: () => 49,
}));

describe("SpotlightList", () => {
  const mockSpotlights: Spotlight[] = [
    {
      id: "1",
      video_path: "video1.mp4",
      author: "Artist 1",
      title: "Song 1",
      description: "Desc 1",
    },
    {
      id: "2",
      video_path: "video2.mp4",
      author: "Artist 2",
      title: "Song 2",
      description: "Desc 2",
    },
  ];

  beforeEach(() => {
    capturedFlashListProps = null;
    useSpotlightStore.getState().setVisibleIndex(0);
  });

  it("renders list of items", () => {
    const { getByText } = render(<SpotlightList data={mockSpotlights} />);
    expect(getByText("Song 1")).toBeTruthy();
    expect(getByText("Song 2")).toBeTruthy();
  });

  it("initially sets the first item as visible", () => {
    const { getByTestId } = render(<SpotlightList data={mockSpotlights} />);
    expect(getByTestId("is-visible-1").children[0]).toBe("true");
    expect(getByTestId("is-visible-2").children[0]).toBe("false");
  });

  it("再レンダーしても onViewableItemsChanged と viewabilityConfig の参照が維持される", () => {
    const { rerender } = render(<SpotlightList data={mockSpotlights} />);
    const initialOnViewableItemsChanged =
      capturedFlashListProps.onViewableItemsChanged;
    const initialViewabilityConfig = capturedFlashListProps.viewabilityConfig;

    rerender(<SpotlightList data={[...mockSpotlights]} />);

    expect(capturedFlashListProps.onViewableItemsChanged).toBe(
      initialOnViewableItemsChanged,
    );
    expect(capturedFlashListProps.viewabilityConfig).toBe(
      initialViewabilityConfig,
    );
    expect(capturedFlashListProps.viewabilityConfig).toEqual({
      itemVisiblePercentThreshold: 50,
    });
  });

  it("onViewableItemsChanged 発火で visibleIndex を更新し、空配列や index: null では更新しない", () => {
    const { getByTestId } = render(<SpotlightList data={mockSpotlights} />);

    act(() => {
      capturedFlashListProps.onViewableItemsChanged({
        viewableItems: [{ index: 1 }],
      });
    });
    expect(useSpotlightStore.getState().visibleIndex).toBe(1);
    expect(getByTestId("is-visible-2").children[0]).toBe("true");

    act(() => {
      capturedFlashListProps.onViewableItemsChanged({ viewableItems: [] });
      capturedFlashListProps.onViewableItemsChanged({
        viewableItems: [{ index: null }],
      });
    });
    expect(useSpotlightStore.getState().visibleIndex).toBe(1);
  });

  it("isParentFocused が false の場合は null を返す", () => {
    const { queryByTestId } = render(
      <SpotlightList data={mockSpotlights} isParentFocused={false} />,
    );
    expect(queryByTestId("spotlight-item-1")).toBeNull();
  });
});

