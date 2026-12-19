import React from "react";
import { render, act } from "@testing-library/react-native";
import OnRepeatPlayerList from "@/components/onRepeat/player/OnRepeatPlayerList";
import Song from "@/types";

let capturedFlashListProps: any = null;

// FlashList をモック（テスト環境では正しくレンダリングされないため）
jest.mock("@shopify/flash-list", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    FlashList: (props: any) => {
      capturedFlashListProps = props;
      const { data, renderItem, keyExtractor } = props;
      return (
        <View testID="flash-list">
          {data.map((item: any, index: number) => (
            <React.Fragment key={keyExtractor ? keyExtractor(item, index) : index}>
              {renderItem({ item, index })}
            </React.Fragment>
          ))}
        </View>
      );
    },
  };
});

// OnRepeatPlayerItem をモック
jest.mock("@/components/onRepeat/player/OnRepeatPlayerItem", () => {
  const { View, Text } = require("react-native");
  return function MockOnRepeatPlayerItem({
    song,
    isVisible,
  }: {
    song: Song;
    isVisible: boolean;
  }) {
    return (
      <View testID={`on-repeat-player-item-${song.id}`}>
        <Text>{song.title}</Text>
        <Text testID={`is-visible-${song.id}`}>{isVisible.toString()}</Text>
      </View>
    );
  };
});

describe("OnRepeatPlayerList", () => {
  const mockSongs: Song[] = [
    {
      id: "1",
      user_id: "user1",
      title: "Song 1",
      author: "Artist 1",
      image_path: "https://example.com/image1.jpg",
      song_path: "https://example.com/song1.mp3",
      created_at: "2024-01-01",
    },
    {
      id: "2",
      user_id: "user1",
      title: "Song 2",
      author: "Artist 2",
      image_path: "https://example.com/image2.jpg",
      song_path: "https://example.com/song2.mp3",
      created_at: "2024-01-01",
    },
    {
      id: "3",
      user_id: "user1",
      title: "Song 3",
      author: "Artist 3",
      image_path: "https://example.com/image3.jpg",
      song_path: "https://example.com/song3.mp3",
      created_at: "2024-01-01",
    },
  ];

  beforeEach(() => {
    capturedFlashListProps = null;
  });

  it("曲のリストをレンダリングすること", () => {
    const { getByText } = render(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    );

    expect(getByText("Song 1")).toBeTruthy();
    expect(getByText("Song 2")).toBeTruthy();
    expect(getByText("Song 3")).toBeTruthy();
  });

  it("currentIndex の曲のみ isVisible が true であること", () => {
    const { getByTestId } = render(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={0}
        onIndexChange={jest.fn()}
      />
    );

    expect(getByTestId("is-visible-1").children[0]).toBe("true");
    expect(getByTestId("is-visible-2").children[0]).toBe("false");
    expect(getByTestId("is-visible-3").children[0]).toBe("false");
  });

  it("currentIndex が 1 の場合、2曲目のみ isVisible が true であること", () => {
    const { getByTestId } = render(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={1}
        onIndexChange={jest.fn()}
      />
    );

    expect(getByTestId("is-visible-1").children[0]).toBe("false");
    expect(getByTestId("is-visible-2").children[0]).toBe("true");
    expect(getByTestId("is-visible-3").children[0]).toBe("false");
  });

  it("isParentFocused が false の場合、null を返すこと", () => {
    const { queryByTestId } = render(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={0}
        onIndexChange={jest.fn()}
        isParentFocused={false}
      />
    );

    expect(queryByTestId("on-repeat-player-item-1")).toBeNull();
  });

  it("currentIndex や onIndexChange が変わっても onViewableItemsChanged と viewabilityConfig の参照が維持され、最新の onIndexChange が呼ばれること", () => {
    const firstOnIndexChange = jest.fn();
    const secondOnIndexChange = jest.fn();

    const { rerender } = render(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={0}
        onIndexChange={firstOnIndexChange}
      />,
    );

    const initialOnViewableItemsChanged =
      capturedFlashListProps.onViewableItemsChanged;
    const initialViewabilityConfig = capturedFlashListProps.viewabilityConfig;

    rerender(
      <OnRepeatPlayerList
        songs={mockSongs}
        currentIndex={1}
        onIndexChange={secondOnIndexChange}
      />,
    );

    // FlashList 要件: マウント後に参照が変わらないこと
    expect(capturedFlashListProps.onViewableItemsChanged).toBe(
      initialOnViewableItemsChanged,
    );
    expect(capturedFlashListProps.viewabilityConfig).toBe(
      initialViewabilityConfig,
    );
    expect(capturedFlashListProps.viewabilityConfig).toEqual({
      itemVisiblePercentThreshold: 50,
    });

    // currentIndex と同じ値・空配列・index null では呼ばれないこと
    act(() => {
      capturedFlashListProps.onViewableItemsChanged({
        viewableItems: [{ index: 1 }],
      });
      capturedFlashListProps.onViewableItemsChanged({ viewableItems: [] });
      capturedFlashListProps.onViewableItemsChanged({
        viewableItems: [{ index: null }],
      });
    });
    expect(firstOnIndexChange).not.toHaveBeenCalled();
    expect(secondOnIndexChange).not.toHaveBeenCalled();

    // 別インデックスで発火時は最新の onIndexChange が呼ばれること
    act(() => {
      capturedFlashListProps.onViewableItemsChanged({
        viewableItems: [{ index: 2 }],
      });
    });
    expect(firstOnIndexChange).not.toHaveBeenCalled();
    expect(secondOnIndexChange).toHaveBeenCalledTimes(1);
    expect(secondOnIndexChange).toHaveBeenCalledWith(2);
  });
});


