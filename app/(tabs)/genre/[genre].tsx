import React, { useCallback, useMemo } from "react";
import {
  View,
  StyleSheet,
  Text,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useFocusEffect, useRouter } from "expo-router";
import { CloudOff, Music2 } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import ListItem from "@/components/item/ListItem";
import { ItemOptionsSheet } from "@/components/item/ItemOptionsMenu";
import Loading from "@/components/common/Loading";
import Error from "@/components/common/Error";
import { usePlayControls } from "@/hooks/audio/useAudioPlayer";
import { useLocalSearchParams } from "expo-router";
import { useHeaderStore } from "@/hooks/stores/useHeaderStore";
import Song from "@/types";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { COLORS, FONTS } from "@/constants/theme";
import Animated, { FadeInDown, FadeInUp } from "react-native-reanimated";
import BackButton from "@/components/common/BackButton";
import { useStableCallback } from "@/hooks/common/useStableCallback";
import { useContentBottomPadding } from "@/hooks/common/useContentBottomPadding";
import { useSongOptionsMenu } from "@/hooks/common/useSongOptionsMenu";
import { useGetSongsByGenre } from "@/hooks/data/useGetSongsByGenre";

export default function GenreSongsScreen() {
  const router = useRouter();
  const { genre } = useLocalSearchParams<{ genre: string }>();
  const setShowHeader = useHeaderStore((state) => state.setShowHeader);
  const { isOnline } = useNetworkStatus();
  const bottomPadding = useContentBottomPadding();
  const {
    selectedSong,
    isSongOptionsVisible,
    openSongOptions,
    closeSongOptions,
  } = useSongOptionsMenu();

  const {
    data: genreSongs = [],
    isLoading,
    error,
  } = useGetSongsByGenre(genre, isOnline);

  useFocusEffect(
    useCallback(() => {
      setShowHeader(false);
      return () => {
        setShowHeader(true);
      };
    }, [setShowHeader]),
  );

  const { togglePlayPause } = usePlayControls(genreSongs, "genre", genre);

  const handleSongPress = useStableCallback(
    async (song: Song) => {
      await togglePlayPause(song);
    },
  );

  const renderItem = useCallback(
    ({ item }: { item: Song }) => (
      <ListItem
        song={item}
        onPress={handleSongPress}
        onOpenMenu={openSongOptions}
      />
    ),
    [handleSongPress, openSongOptions],
  );

  const keyExtractor = useCallback((item: Song) => item.id, []);

  const listHeader = useMemo(
    () => (
      <Animated.View
        entering={FadeInDown.delay(200)}
        style={styles.listHeader}
      >
        <View style={styles.countBadge}>
          <Music2 color={COLORS.primary} size={14} />
          <Text style={styles.countText}>
            {genreSongs.length} Curated Tracks
          </Text>
        </View>
        <View style={styles.divider} />
      </Animated.View>
    ),
    [genreSongs.length],
  );

  if (!isOnline) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
        </View>
        <View style={[styles.container, styles.center, { paddingBottom: bottomPadding }]}>
          <CloudOff size={64} color={COLORS.subText} strokeWidth={1} />
          <Text style={styles.emptyText}>You are offline</Text>
          <Text style={styles.emptySubText}>
            Genre search is only available when online
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isLoading)
    return (
      <Loading variant="list" listProps={{ count: 7, showHeader: true }} />
    );
  if (error) return <Error message={error.message} />;

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <View style={styles.header}>
          <BackButton onPress={() => router.back()} />
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerSubtitle}>EXPLORE GENRE</Text>
            <Animated.Text
              entering={FadeInUp.duration(600)}
              style={styles.title}
            >
              {genre}
            </Animated.Text>
          </View>
          <View style={{ width: 44 }} />
        </View>

        <View style={styles.listWrapper}>
          <FlashList
            data={genreSongs}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            contentContainerStyle={[styles.listContainer, { paddingBottom: bottomPadding }]}
            ListHeaderComponent={listHeader}
          />
        </View>
      </SafeAreaView>

      <ItemOptionsSheet
        song={selectedSong}
        visible={isSongOptionsVisible}
        onClose={closeSongOptions}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerTitleContainer: {
    alignItems: "center",
    flex: 1,
  },
  headerSubtitle: {
    color: COLORS.primary,
    fontSize: 10,
    fontFamily: FONTS.semibold,
    letterSpacing: 2,
    marginBottom: 4,
  },
  backButton: {
    // BackButton コンポーネントに統一 (スタイルは内部で管理)
  },
  title: {
    color: COLORS.text,
    fontSize: 32,
    fontFamily: FONTS.title,
    textAlign: "center",
  },
  listWrapper: {
    flex: 1,
    marginTop: 20,
  },
  listContainer: {
    paddingHorizontal: 20,
  },
  listHeader: {
    marginBottom: 20,
  },
  countBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(212, 175, 55, 0.08)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: "flex-start",
    marginBottom: 16,
  },
  countText: {
    color: COLORS.primary,
    fontSize: 12,
    fontFamily: FONTS.semibold,
    letterSpacing: 0.5,
  },
  divider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.05)",
    width: "100%",
  },
  center: {
    justifyContent: "center",
    alignItems: "center",
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 20,
    fontFamily: FONTS.semibold,
    marginTop: 24,
  },
  emptySubText: {
    color: COLORS.subText,
    fontSize: 14,
    fontFamily: FONTS.body,
    marginTop: 8,
    textAlign: "center",
    paddingHorizontal: 40,
  },
});
