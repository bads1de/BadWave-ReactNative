import React, { memo, useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Dimensions,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { ImageBackground } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { usePlayControls } from "@/hooks/audio/useAudioPlayer";
import { LinearGradient } from "expo-linear-gradient";
import Song from "@/types";
import { useGetLocalTrendSongs } from "@/hooks/data/useGetLocalTrendSongs";
import { useSyncTrendSongs } from "@/hooks/sync/useSyncTrendSongs";
import CustomButton from "@/components/common/CustomButton";
import Loading from "@/components/common/Loading";
import Error from "@/components/common/Error";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useDownloadedSongs } from "@/hooks/downloads/useDownloadedSongs";
import { useStableCallback } from "@/hooks/common/useStableCallback";

import { useThemeStore } from "@/hooks/stores/useThemeStore";

interface TrendItemProps {
  song: Song;
  index: number;
  onPlay: (song: Song) => void;
  isDisabled: boolean;
}

const { width } = Dimensions.get("window");
const ITEM_WIDTH = width * 0.6;

// TrendItemをメモ化
const TrendItem = memo(
  ({ song, index, onPlay, isDisabled }: TrendItemProps) => {
    const colors = useThemeStore((state) => state.colors);
    return (
      <TouchableOpacity
        style={[
          styles.itemContainer,
          isDisabled && styles.itemContainerDisabled,
        ]}
        onPress={() => !isDisabled && onPlay(song)}
        activeOpacity={0.7}
        disabled={isDisabled}
      >
        <ImageBackground
          source={{ uri: song.image_path }}
          style={[styles.image, isDisabled && { opacity: 0.5 }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          recyclingKey={String(song.id)}
        >
          <LinearGradient
            colors={["transparent", "rgba(0,0,0,0.9)"]}
            style={styles.gradient}
          />
        </ImageBackground>
        <View style={styles.blurContainer}>
          <View
            style={[
              styles.rankContainer,
              { backgroundColor: colors.activeTab },
            ]}
          >
            <Text style={styles.rankText}>#{index + 1}</Text>
          </View>
          <View style={styles.textContainer}>
            <Text
              style={[styles.titleText, isDisabled && { opacity: 0.5 }]}
              numberOfLines={1}
            >
              {song.title}
            </Text>
            <Text
              style={[styles.authorText, isDisabled && { opacity: 0.5 }]}
              numberOfLines={1}
            >
              {song.author}
            </Text>
            <View style={styles.statsContainer}>
              <Ionicons
                name="play-circle"
                size={16}
                color={isDisabled ? "#666" : colors.primary}
              />
              <Text style={[styles.statsText, isDisabled && { color: "#666" }]}>
                {Number(song.count).toLocaleString()}
              </Text>
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  },
);

TrendItem.displayName = "TrendItem";

// 期間セレクタをコンポーネントとして分離
const PeriodSelector = memo(
  ({
    period,
    setPeriod,
  }: {
    period: "all" | "month" | "week" | "day";
    setPeriod: (period: "all" | "month" | "week" | "day") => void;
  }) => {
    const colors = useThemeStore((state) => state.colors);

    const activeButtonStyle = {
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
    };

    return (
      <View style={styles.periodSelector}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.periodButtons}
        >
          <CustomButton
            label="All"
            isActive={period === "all"}
            activeStyle={[styles.periodButtonActive, activeButtonStyle]}
            inactiveStyle={styles.periodButton}
            activeTextStyle={styles.periodButtonTextActive}
            inactiveTextStyle={styles.periodButtonText}
            onPress={() => setPeriod("all")}
          />
          <CustomButton
            label="Month"
            isActive={period === "month"}
            activeStyle={[styles.periodButtonActive, activeButtonStyle]}
            inactiveStyle={styles.periodButton}
            activeTextStyle={styles.periodButtonTextActive}
            inactiveTextStyle={styles.periodButtonText}
            onPress={() => setPeriod("month")}
          />
          <CustomButton
            label="Week"
            isActive={period === "week"}
            activeStyle={[styles.periodButtonActive, activeButtonStyle]}
            inactiveStyle={styles.periodButton}
            activeTextStyle={styles.periodButtonTextActive}
            inactiveTextStyle={styles.periodButtonText}
            onPress={() => setPeriod("week")}
          />
          <CustomButton
            label="Day"
            isActive={period === "day"}
            activeStyle={[styles.periodButtonActive, activeButtonStyle]}
            inactiveStyle={styles.periodButton}
            activeTextStyle={styles.periodButtonTextActive}
            inactiveTextStyle={styles.periodButtonText}
            onPress={() => setPeriod("day")}
          />
        </ScrollView>
      </View>
    );
  },
);

PeriodSelector.displayName = "PeriodSelector";

function TrendBoard() {
  const [period, setPeriod] = useState<"all" | "month" | "week" | "day">("all");
  const { isOnline } = useNetworkStatus();
  const { songs: downloadedSongs } = useDownloadedSongs();

  // ダウンロード済み曲のIDセットを作成（O(1)検索用）
  const downloadedSongIds = useMemo(
    () => new Set(downloadedSongs.map((d) => d.id)),
    [downloadedSongs],
  );

  // SQLite から取得（Local-First）
  const { data: trends = [], isLoading, error } = useGetLocalTrendSongs(period);
  const { triggerSync: syncPeriodTrends, isSyncing: isSyncingPeriod } =
    useSyncTrendSongs(period);
  const syncedPeriodsRef = useRef<Set<string>>(new Set());

  // "all" 以外の期間でローカルキャッシュが空の場合、オンラインなら1回だけオンデマンド同期する
  useEffect(() => {
    if (
      period !== "all" &&
      isOnline &&
      !isLoading &&
      trends.length === 0 &&
      !syncedPeriodsRef.current.has(period)
    ) {
      syncedPeriodsRef.current.add(period);
      void syncPeriodTrends();
    }
  }, [period, isOnline, isLoading, trends.length, syncPeriodTrends]);

  const { togglePlayPause } = usePlayControls(trends);

  // メモ化されたコールバック
  const onPlay = useStableCallback(
    async (song: Song) => {
      await togglePlayPause(song);
    },
  );

  // キー抽出関数をメモ化
  const keyExtractor = useCallback((item: Song) => item.id, []);

  const extraData = useMemo(
    () => ({ downloadedSongIds, isOnline }),
    [downloadedSongIds, isOnline],
  );

  const renderItem = useCallback(
    ({
      item,
      index,
      extraData,
    }: {
      item: Song;
      index: number;
      extraData?: { downloadedSongIds: Set<string>; isOnline: boolean };
    }) => {
      const isDownloaded = extraData?.downloadedSongIds.has(item.id) ?? false;
      const isDisabled = !(extraData?.isOnline ?? true) && !isDownloaded;
      return (
        <TrendItem
          song={item}
          index={index}
          onPlay={onPlay}
          isDisabled={isDisabled}
        />
      );
    },
    [onPlay],
  );

  if (isLoading || (isSyncingPeriod && trends.length === 0))
    return (
      <Loading
        variant="list"
        listProps={{
          count: 3,
          avatarSize: 80,
          avatarRadius: 16,
          itemHeight: 96,
          paddingHorizontal: 16,
        }}
      />
    );

  if (error) return <Error message={error.message} />;

  const hasTrends = trends.length > 0;

  return (
    <View style={styles.container}>
      <PeriodSelector period={period} setPeriod={setPeriod} />
      {hasTrends ? (
        <View style={styles.list}>
          <FlashList
            data={trends}
            horizontal
            keyExtractor={keyExtractor}
            renderItem={renderItem}
            extraData={extraData}
            showsHorizontalScrollIndicator={false}
            snapToInterval={ITEM_WIDTH + 16}
            decelerationRate="fast"
            contentContainerStyle={styles.listContent}
            removeClippedSubviews={true}
          />
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>トレンドデータがありません</Text>
        </View>
      )}
    </View>
  );
}

// コンポーネント全体をメモ化してエクスポート
export default memo(TrendBoard);

const styles = StyleSheet.create({
  container: {
    paddingVertical: 24,
  },
  list: {
    height: ITEM_WIDTH * 1.2,
  },
  listContent: {
    paddingHorizontal: 8,
  },
  itemContainer: {
    width: ITEM_WIDTH,
    height: ITEM_WIDTH * 1.2,
    marginHorizontal: 8,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: "#111",
    elevation: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  itemContainerDisabled: {
    opacity: 0.5,
  },
  image: {
    width: "100%",
    height: "100%",
  },
  gradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: "50%",
  },
  blurContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    padding: 16,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  rankContainer: {
    position: "absolute",
    top: -45,
    left: 8,
    backgroundColor: "#4c1d95",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  rankText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "700",
  },
  textContainer: {
    gap: 4,
  },
  titleText: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "700",
  },
  authorText: {
    color: "#e5e5e5",
    fontSize: 16,
  },
  statsContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    gap: 6,
  },
  statsText: {
    color: "#fff",
    fontSize: 14,
  },
  periodSelector: {
    marginBottom: 16,
    paddingHorizontal: 16,
  },
  periodButtons: {
    paddingVertical: 8,
    gap: 12,
  },
  periodButton: {
    backgroundColor: "rgba(255,255,255,0.1)",
  },
  periodButtonActive: {
    backgroundColor: "#4c1d95",
    shadowColor: "#4c1d95",
    shadowOffset: {
      width: 0,
      height: 0,
    },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 5,
  },
  periodButtonText: {
    color: "rgba(255,255,255,0.6)",
  },
  periodButtonTextActive: {
    color: "#fff",
    textShadowColor: "rgba(255,255,255,0.3)",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 4,
  },
  emptyContainer: {
    height: ITEM_WIDTH * 1.2,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  emptyText: {
    fontSize: 16,
    color: "#666",
    textAlign: "center",
  },
});
