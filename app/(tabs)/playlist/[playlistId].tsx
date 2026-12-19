import React, { useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
} from "react-native";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import Toast from "react-native-toast-message";

import Song, { Playlist } from "@/types";
import { useAuth } from "@/providers/AuthProvider";
import { usePlayControls } from "@/hooks/audio/useAudioPlayer";
import { useHeaderStore } from "@/hooks/stores/useHeaderStore";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import ListItem from "@/components/item/ListItem";
import { ItemOptionsSheet } from "@/components/item/ItemOptionsMenu";
import Loading from "@/components/common/Loading";
import Error from "@/components/common/Error";
import PlaylistOptionsMenu from "@/components/playlist/PlaylistOptionsMenu";
import BackButton from "@/components/common/BackButton";
import { useGetPlaylistSongs } from "@/hooks/data/useGetPlaylistSongs";
import { useGetLocalPlaylist } from "@/hooks/data/useGetLocalPlaylist";
import { useMutatePlaylistSong } from "@/hooks/mutations/useMutatePlaylistSong";
import { useOfflineGuard } from "@/hooks/common/useOfflineGuard";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useSongOptionsMenu } from "@/hooks/common/useSongOptionsMenu";
import getPublicPlaylistById from "@/actions/playlist/getPublicPlaylistById";
import { FONTS } from "@/constants/theme";
import { ThemeDefinition } from "@/constants/ThemeColors";
import { useStableCallback } from "@/hooks/common/useStableCallback";
import { getErrorMessage } from "@/lib/utils/error";
import { CACHED_QUERIES, ROUTES } from "@/constants";
import { useContentBottomPadding } from "@/hooks/common/useContentBottomPadding";

const { width } = Dimensions.get("window");

interface PlaylistDetailHeaderProps {
  playlist: Playlist | null;
  playlistId: string;
  songs: Song[];
  isOwner: boolean;
  colors: ThemeDefinition["colors"];
  onBack: () => void;
  onPlayAll: () => void;
}

function PlaylistDetailHeader({
  playlist,
  playlistId,
  songs,
  isOwner,
  colors,
  onBack,
  onPlayAll,
}: PlaylistDetailHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.thumbnailContainer}>
        <Image
          source={{ uri: playlist?.image_path }}
          style={styles.thumbnail}
          contentFit="cover"
          cachePolicy="memory-disk"
          priority="high"
          recyclingKey={playlist?.id ?? playlistId}
        />
        <LinearGradient
          colors={["transparent", "rgba(10,10,10,0.4)", colors.background]}
          style={styles.thumbnailGradient}
        />

        {/* 戻るボタン */}
        <BackButton onPress={onBack} style={styles.backButton} />
      </View>

      <View style={styles.infoWrapper}>
        <View style={[styles.infoContainer, { borderColor: colors.border }]}>
          <View style={styles.titleRow}>
            <Text
              style={[styles.title, { color: colors.text }]}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {playlist?.title}
            </Text>
            {playlist?.is_public ? (
              <View
                style={[
                  styles.privacyBadge,
                  {
                    borderColor: colors.glow,
                    backgroundColor: colors.glow + "10",
                  },
                ]}
              >
                <Ionicons name="globe-outline" size={12} color={colors.text} />
                <Text style={[styles.privacyText, { color: colors.text }]}>
                  Public
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.privacyBadge,
                  {
                    borderColor: colors.border,
                    backgroundColor: "rgba(255,255,255,0.03)",
                  },
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={12}
                  color={colors.subText}
                />
                <Text style={[styles.privacyText, { color: colors.subText }]}>
                  Private
                </Text>
              </View>
            )}
          </View>

          <View style={styles.metaContainer}>
            <View style={styles.metaItem}>
              <Ionicons
                name="musical-notes-outline"
                size={14}
                color={colors.primary}
              />
              <Text style={[styles.metaText, { color: colors.subText }]}>
                {songs.length} tracks
              </Text>
            </View>
            <View
              style={[styles.metaDot, { backgroundColor: colors.border }]}
            />
            <View style={styles.metaItem}>
              <Ionicons
                name="person-outline"
                size={14}
                color={colors.primary}
              />
              <Text style={[styles.metaText, { color: colors.subText }]}>
                {isOwner ? "Your collection" : "Curated Playlist"}
              </Text>
            </View>
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[
                styles.playAllButton,
                {
                  backgroundColor: colors.primary,
                  shadowColor: colors.primary,
                },
              ]}
              onPress={onPlayAll}
              activeOpacity={0.8}
            >
              <Ionicons name="play" size={18} color={colors.text} />
              <Text style={[styles.playAllText, { color: colors.text }]}>
                PLAY
              </Text>
            </TouchableOpacity>

            <PlaylistOptionsMenu
              playlistId={playlistId}
              userId={playlist?.user_id}
              currentTitle={playlist?.title}
              isPublic={playlist?.is_public}
              songs={songs}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

interface PlaylistDetailEmptyProps {
  colors: ThemeDefinition["colors"];
}

function PlaylistDetailEmpty({ colors }: PlaylistDetailEmptyProps) {
  return (
    <View style={styles.emptyContainer}>
      <Ionicons name="musical-notes-outline" size={64} color={colors.border} />
      <Text style={[styles.emptyText, { color: colors.text }]}>
        Empty Playlist
      </Text>
      <Text style={[styles.emptySubText, { color: colors.subText }]}>
        Add tracks from your discovery
      </Text>
    </View>
  );
}

export default function PlaylistDetailScreen() {
  const router = useRouter();
  const { playlistId } = useLocalSearchParams<{ playlistId: string }>();
  const { session } = useAuth();
  const colors = useThemeStore((state) => state.colors);
  const setShowHeader = useHeaderStore((state) => state.setShowHeader);
  const bottomPadding = useContentBottomPadding();
  const {
    selectedSong,
    isSongOptionsVisible,
    openSongOptions,
    closeSongOptions,
  } = useSongOptionsMenu();

  useFocusEffect(
    useCallback(() => {
      setShowHeader(false);
      return () => {
        setShowHeader(true);
      };
    }, [setShowHeader]),
  );

  // ローカルファースト同期データの取得
  const {
    songs: playlistSongs = [],
    isLoading,
    error,
  } = useGetPlaylistSongs(playlistId);

  const {
    playlist,
    isLoading: isLoadingPlaylist,
    error: playlistError,
  } = useGetLocalPlaylist(playlistId);

  // プレイリスト編集フック（削除用）- オンライン必須
  const { removeSong } = useMutatePlaylistSong(session?.user?.id);
  const { guardAction } = useOfflineGuard();
  const { isOnline } = useNetworkStatus();

  // ローカルDBに存在しない公開プレイリストはオンライン時のみリモートから直接取得（SQLite へは保存しない）
  const {
    data: remotePublicData,
    isLoading: isLoadingRemote,
    error: remoteError,
  } = useQuery({
    queryKey: [CACHED_QUERIES.getPublicPlaylists, "detail", playlistId],
    queryFn: () => getPublicPlaylistById(playlistId!),
    enabled: !!playlistId && !isLoadingPlaylist && !playlist && isOnline,
  });

  const resolvedPlaylist = playlist ?? remotePublicData?.playlist ?? null;
  const resolvedSongs = useMemo(
    () => (playlist ? playlistSongs : (remotePublicData?.songs ?? [])),
    [playlist, playlistSongs, remotePublicData?.songs],
  );
  const currentUserId = session?.user?.id;
  const playlistOwnerId = resolvedPlaylist?.user_id;
  const isOwner = Boolean(
    currentUserId && playlistOwnerId && currentUserId === playlistOwnerId,
  );

  // 曲削除ハンドラ（オフラインガード付き）
  const handleDeleteSong = useCallback(
    (song: Song) => {
      const action = async () => {
        try {
          await removeSong.mutateAsync({ songId: song.id, playlistId });
          Toast.show({
            type: "success",
            text1: "曲を削除しました",
          });
        } catch (error: unknown) {
          Toast.show({
            type: "error",
            text1: "エラーが発生しました",
            text2: getErrorMessage(error),
          });
        }
      };
      guardAction(
        action,
        "プレイリストの編集にはインターネット接続が必要です",
      )();
    },
    [removeSong, playlistId, guardAction],
  );

  const { togglePlayPause } = usePlayControls(
    resolvedSongs,
    "playlist",
    playlistId,
  );

  // 曲をクリックしたときのハンドラをメモ化
  const handleSongPress = useStableCallback(
    async (song: Song) => {
      await togglePlayPause(song);
    },
  );

  const handleDeleteSelectedSong = useCallback(() => {
    if (!selectedSong) return;
    handleDeleteSong(selectedSong);
  }, [selectedSong, handleDeleteSong]);

  const handleBack = useCallback(() => {
    router.push(ROUTES.library);
  }, [router]);

  const handlePlayAll = useCallback(() => {
    if (resolvedSongs.length > 0) {
      handleSongPress(resolvedSongs[0]);
    }
  }, [resolvedSongs, handleSongPress]);

  const renderSongs = useCallback(
    ({ item }: { item: Song }) => (
      <ListItem
        song={item}
        onPress={handleSongPress}
        imageSize="medium"
        showStats={true}
        onOpenMenu={openSongOptions}
      />
    ),
    [handleSongPress, openSongOptions],
  );

  // keyExtractor関数をメモ化
  const keyExtractor = useCallback((item: Song) => item.id, []);

  const listContentStyle = useMemo(
    () => ({ paddingBottom: bottomPadding }),
    [bottomPadding],
  );

  if (isLoading || isLoadingPlaylist || (!playlist && isLoadingRemote))
    return <Loading variant="playlist-detail" />;
  if (error || playlistError || (!playlist && remoteError))
    return (
      <Error
        message={error?.message || playlistError?.message || remoteError?.message}
      />
    );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <FlashList
        data={resolvedSongs}
        keyExtractor={keyExtractor}
        renderItem={renderSongs}
        ListHeaderComponent={
          <PlaylistDetailHeader
            playlist={resolvedPlaylist}
            playlistId={playlistId}
            songs={resolvedSongs}
            isOwner={isOwner}
            colors={colors}
            onBack={handleBack}
            onPlayAll={handlePlayAll}
          />
        }
        contentContainerStyle={listContentStyle}
        key={"playlist-songs-list"}
        ListEmptyComponent={<PlaylistDetailEmpty colors={colors} />}
      />

      <ItemOptionsSheet
        song={selectedSong}
        onDelete={isOwner ? handleDeleteSelectedSong : undefined}
        currentPlaylistId={playlistId}
        visible={isSongOptionsVisible}
        onClose={closeSongOptions}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    width: "100%",
  },
  thumbnailContainer: {
    width: width,
    height: width * 1.05,
    position: "relative",
  },
  thumbnail: {
    width: "100%",
    height: "100%",
  },
  thumbnailGradient: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: "50%",
  },
  backButton: {
    position: "absolute",
    top: 20,
    left: 20,
    zIndex: 10,
  },
  infoWrapper: {
    marginTop: -width * 0.35,
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  infoContainer: {
    padding: 24,
    borderRadius: 28,
    overflow: "hidden",
    backgroundColor: "rgba(20, 20, 20, 0.65)",
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 10,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontFamily: FONTS.title,
    flex: 1,
    marginRight: 12,
    lineHeight: 34,
  },
  privacyBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  privacyText: {
    fontSize: 10,
    fontFamily: FONTS.semibold,
    marginLeft: 4,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  metaContainer: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    marginBottom: 24,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  metaText: {
    fontSize: 12,
    fontFamily: FONTS.body,
    marginLeft: 6,
    opacity: 0.8,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginHorizontal: 10,
    opacity: 0.4,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  playAllButton: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  playAllText: {
    fontSize: 14,
    fontFamily: FONTS.bold,
    marginLeft: 8,
    letterSpacing: 1,
  },
  emptyContainer: {
    paddingTop: 60,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 20,
    fontFamily: FONTS.title,
    marginTop: 20,
  },
  emptySubText: {
    fontSize: 14,
    fontFamily: FONTS.body,
    marginTop: 8,
    textAlign: "center",
    opacity: 0.6,
  },
});
