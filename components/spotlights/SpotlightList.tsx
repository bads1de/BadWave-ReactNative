import React, { useRef, useCallback, useEffect } from "react";
import { ViewToken, Dimensions } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Spotlight } from "@/types";
import SpotlightItem from "@/components/spotlights/SpotlightItem";
// SDK 56 以降、react-navigation は expo-router のエントリポイント経由で import する
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useSpotlightStore } from "@/hooks/stores/useSpotlightStore";

interface SpotlightListProps {
  data: Spotlight[];
  isParentFocused?: boolean;
}

const { height } = Dimensions.get("window");

const VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 50,
};

export default function SpotlightList({
  data,
  isParentFocused = true,
}: SpotlightListProps) {
  const tabBarHeight = useBottomTabBarHeight();
  const setVisibleIndex = useSpotlightStore((state) => state.setVisibleIndex);
  const setVisibleIndexRef = useRef(setVisibleIndex);

  useEffect(() => {
    setVisibleIndexRef.current = setVisibleIndex;
  }, [setVisibleIndex]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (viewableItems.length > 0) {
        const visibleItem = viewableItems[0];

        if (visibleItem.index !== null) {
          setVisibleIndexRef.current(visibleItem.index);
        }
      }
    },
    [],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: Spotlight; index: number }) => (
      <SpotlightItem
        item={item}
        index={index}
        isParentFocused={isParentFocused}
        bottomPadding={tabBarHeight}
      />
    ),
    [isParentFocused, tabBarHeight],
  );

  const keyExtractor = useCallback((item: Spotlight) => item.id, []);

  // タブがフォーカスを失った場合はリストをアンマウントしてリソースを解放
  if (!isParentFocused) {
    return null;
  }

  return (
    <FlashList
      data={data}
      extraData={isParentFocused}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      pagingEnabled
      showsVerticalScrollIndicator={false}
      snapToInterval={height}
      decelerationRate="fast"
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY_CONFIG}
      drawDistance={height}
    />
  );
}
