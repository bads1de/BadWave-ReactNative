/**
 * @file spotlights.tsx
 * @description Spotlights（注目の楽曲動画）機能のメイン画面コンポーネントです。
 */
import React, { useCallback } from "react";
import { View, StyleSheet, Text } from "react-native";
import { useFocusEffect } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import TrackPlayer from "@rntp/player";
import SpotlightList from "@/components/spotlights/SpotlightList";
import Loading from "@/components/common/Loading";
import Error from "@/components/common/Error";
import { useHeaderStore } from "@/hooks/stores/useHeaderStore";
import { usePlayerStore } from "@/hooks/stores/usePlayerStore";
import { useSpotlightStore } from "@/hooks/stores/useSpotlightStore";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useGetLocalSpotlights } from "@/hooks/data/useGetLocalSpotlights";
import { CloudOff } from "lucide-react-native";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { FONTS } from "@/constants/theme";

export default function SpotlightsScreen() {
  const isFocused = useIsFocused();
  const setShowHeader = useHeaderStore((state) => state.setShowHeader);
  const setIsMiniPlayerVisible = usePlayerStore(
    (state) => state.setIsMiniPlayerVisible,
  );
  const setVisibleIndex = useSpotlightStore((state) => state.setVisibleIndex);
  const { isOnline } = useNetworkStatus();
  const colors = useThemeStore((state) => state.colors);

  // freezeOnBlur: true 下でも離脱時に確実にクリーンアップが走るよう useFocusEffect を使用
  useFocusEffect(
    useCallback(() => {
      setShowHeader(false);
      setIsMiniPlayerVisible(false);
      try {
        TrackPlayer.pause();
      } catch {
        // 未初期化環境でも画面遷移を阻害しない
      }

      return () => {
        setShowHeader(true);
        setIsMiniPlayerVisible(true);
        setVisibleIndex(0);
      };
    }, [setShowHeader, setIsMiniPlayerVisible, setVisibleIndex]),
  );

  // スポットライトのデータをローカルから取得
  const { data: spotlights = [], isLoading, error } = useGetLocalSpotlights();

  if (!isOnline) {
    return (
      <View
        style={[
          styles.container,
          styles.center,
          { backgroundColor: colors.background },
        ]}
      >
        <CloudOff size={64} color={colors.subText} />
        <Text style={[styles.emptyText, { color: colors.text }]}>
          You are offline
        </Text>
        <Text style={[styles.emptySubText, { color: colors.subText }]}>
          Spotlights are only available when online
        </Text>
      </View>
    );
  }

  if (isLoading)
    return (
      <Loading
        variant="list"
        listProps={{ count: 5, avatarSize: 80, avatarRadius: 16 }}
      />
    );
  if (error) return <Error message={error.message} />;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <SpotlightList data={spotlights} isParentFocused={isFocused} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    justifyContent: "center",
    alignItems: "center",
  },
  emptyText: {
    fontSize: 18,
    fontFamily: FONTS.semibold,
    marginTop: 20,
  },
  emptySubText: {
    fontSize: 14,
    fontFamily: FONTS.body,
    marginTop: 8,
    opacity: 0.8,
  },
});
