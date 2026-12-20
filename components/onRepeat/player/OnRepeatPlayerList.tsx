import React, { useRef, useCallback, useEffect, useMemo } from "react";
import { ViewToken, Dimensions } from "react-native";
import { FlashList, FlashListRef } from "@shopify/flash-list";
import Song from "@/types";
import OnRepeatPlayerItem from "@/components/onRepeat/player/OnRepeatPlayerItem";

const { height } = Dimensions.get("screen");

const VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 50,
};

interface OnRepeatPlayerListProps {
  /** 表示する曲のリスト */
  songs: Song[];
  /** 現在表示中の曲のインデックス */
  currentIndex: number;
  /** インデックス変更時のコールバック */
  onIndexChange: (index: number) => void;
  /** フル再生押下時のコールバック */
  onPlayFull?: (song: Song) => void;
  /** 親がフォーカスされているか（falseの場合はnullを返してリソース解放） */
  isParentFocused?: boolean;
}

/**
 * OnRepeat Player のメインリストコンポーネント
 * FlashListを使用した縦スワイプ型のプレビューリスト
 */
export default function OnRepeatPlayerList({
  songs,
  currentIndex,
  onIndexChange,
  onPlayFull,
  isParentFocused = true,
}: OnRepeatPlayerListProps) {
  const listRef = useRef<FlashListRef<Song>>(null);
  const hasScrolledRef = useRef(false);
  // 現在のインデックスとコールバックをrefで保持（onViewableItemsChangedの参照を固定しつつ最新値を参照するため）
  const currentIndexRef = useRef(currentIndex);
  const onIndexChangeRef = useRef(onIndexChange);

  useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  useEffect(() => {
    onIndexChangeRef.current = onIndexChange;
  }, [onIndexChange]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (viewableItems.length > 0) {
        const visibleItem = viewableItems[0];
        if (
          visibleItem.index !== null &&
          visibleItem.index !== currentIndexRef.current
        ) {
          onIndexChangeRef.current(visibleItem.index);
        }
      }
    },
    [],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: Song; index: number }) => {
      const isVisible = index === currentIndex && isParentFocused;
      // 現在のインデックスから前後1曲をプリロード対象とする
      const isPreloading = isParentFocused && Math.abs(index - currentIndex) <= 1;
      
      return (
        <OnRepeatPlayerItem
          song={item}
          isVisible={isVisible}
          isPreloading={isPreloading}
          onPlayFull={onPlayFull}
        />
      );
    },
    [currentIndex, isParentFocused, onPlayFull],
  );

  const extraData = useMemo(
    () => ({ currentIndex, isParentFocused }),
    [currentIndex, isParentFocused],
  );

  // リストが非表示になったらスクロール済みフラグをリセット
  useEffect(() => {
    if (!isParentFocused) {
      hasScrolledRef.current = false;
    }
  }, [isParentFocused]);

  // 初回マウント時または再表示時に指定インデックスへスクロール
  useEffect(() => {
    if (
      isParentFocused &&
      !hasScrolledRef.current &&
      listRef.current &&
      songs.length > 0
    ) {
      if (currentIndex > 0) {
        // 少し遅延させてFlashListのレイアウトが完了してからスクロール
        const timer = setTimeout(() => {
          listRef.current?.scrollToIndex({
            index: currentIndex,
            animated: false,
          });
        }, 100);
        hasScrolledRef.current = true;
        return () => clearTimeout(timer);
      } else {
        hasScrolledRef.current = true;
      }
    }
  }, [currentIndex, songs.length, isParentFocused]);

  const keyExtractor = useCallback((item: Song) => item.id, []);

  // 親がフォーカスを失った場合はリストをアンマウントしてリソースを解放
  if (!isParentFocused) {
    return null;
  }

  return (
    <FlashList
      ref={listRef}
      data={songs}
      extraData={extraData}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      pagingEnabled
      showsVerticalScrollIndicator={false}
      snapToInterval={height}
      decelerationRate="fast"
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={VIEWABILITY_CONFIG}
      drawDistance={height}
      initialScrollIndex={currentIndex}
    />
  );
}
