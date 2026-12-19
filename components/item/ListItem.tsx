import React, { memo, useCallback } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Image } from "expo-image";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import Song from "@/types";
import ItemOptionsMenu, {
  ItemOptionsButton,
} from "@/components/item/ItemOptionsMenu";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { FONTS } from "@/constants/theme";
import { moderateScale } from "react-native-size-matters";

interface ListItemProps {
  song: Song;
  onPress: (song: Song) => void;
  showStats?: boolean;
  imageSize?: "small" | "medium" | "large";
  onDelete?: (song: Song) => void;
  testID?: string;
  currentPlaylistId?: string;
  onOpenMenu?: (song: Song) => void;
}

function ListItem({
  song,
  onPress,
  showStats = true,
  imageSize = "medium",
  onDelete,
  testID,
  currentPlaylistId,
  onOpenMenu,
}: ListItemProps) {
  const getImageSize = () => {
    switch (imageSize) {
      case "small":
        return moderateScale(50);
      case "large":
        return moderateScale(90);
      default:
        return moderateScale(70);
    }
  };

  const router = useRouter();
  const colors = useThemeStore((state) => state.colors);

  const handleDelete = useCallback(() => {
    if (onDelete) {
      onDelete(song);
    }
  }, [onDelete, song]);

  const handlePress = useCallback(() => {
    onPress(song);
  }, [onPress, song]);

  const handleTitlePress = useCallback(() => {
    router.push(`/song/${song.id}`);
  }, [router, song.id]);

  const handleMenuPress = useCallback(() => {
    if (!onOpenMenu) return;
    onOpenMenu(song);
  }, [onOpenMenu, song]);

  return (
    <TouchableOpacity
      style={[
        styles.container,
        {
          backgroundColor: "rgba(255, 255, 255, 0.02)",
          borderColor: "rgba(255, 255, 255, 0.05)",
        },
      ]}
      onPress={handlePress}
      activeOpacity={0.7}
      testID={testID}
    >
      <View
        style={[
          styles.imageContainer,
          { width: getImageSize(), height: getImageSize() },
        ]}
      >
        <Image
          source={{ uri: song.image_path }}
          style={styles.image}
          contentFit="cover"
          cachePolicy="memory-disk" // キャッシュポリシーをメモリ・ディスク併用に変更
          transition={200} // 表示時のアニメーションを追加
          recyclingKey={String(song.id)} // リスト再利用時に前アイテムの画像が残らないようにする
        />
      </View>

      <View style={styles.contentContainer}>
        <TouchableOpacity
          style={styles.textContainer}
          onPress={handleTitlePress}
          activeOpacity={0.7}
        >
          <Text
            style={[styles.title, { color: colors.text }]}
            numberOfLines={1}
          >
            {song.title}
          </Text>
          <Text
            style={[styles.author, { color: colors.subText }]}
            numberOfLines={1}
          >
            {song.author}
          </Text>
        </TouchableOpacity>

        <View style={styles.rightContainer}>
          {showStats && (
            <View style={styles.statsContainer}>
              <View style={styles.statsItem}>
                <Ionicons name="play" size={14} color={colors.primary} />
                <Text style={[styles.statsText, { color: colors.text }]}>
                  {Number(song.count).toLocaleString()}
                </Text>
              </View>
              <View style={styles.statsItem}>
                <Ionicons name="heart" size={14} color={colors.text} />
                <Text style={[styles.statsText, { color: colors.text }]}>
                  {Number(song.like_count).toLocaleString()}
                </Text>
              </View>
              {/* ダウンロード済みのみ表示 */}
              {song.local_song_path && (
                <View style={styles.statsItem}>
                  <Ionicons
                    name="cloud-done"
                    size={14}
                    color={colors.primary}
                  />
                </View>
              )}
            </View>
          )}
        </View>
      </View>
      {onOpenMenu ? (
        <ItemOptionsButton onPress={handleMenuPress} />
      ) : (
        <ItemOptionsMenu
          song={song}
          onDelete={onDelete ? handleDelete : undefined}
          currentPlaylistId={currentPlaylistId}
        />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginVertical: 6,
    borderRadius: 16, // Softer curves
    borderWidth: 1, // Subtle border
    overflow: "hidden",
    padding: 10,
  },
  imageContainer: {
    borderRadius: 8,
    overflow: "hidden",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  contentContainer: {
    flex: 1,
    marginLeft: 12,
  },
  textContainer: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontFamily: FONTS.semibold, // Use FONTS instead of bold
    letterSpacing: 0.3,
  },
  author: {
    fontSize: 13,
    fontFamily: FONTS.body,
    marginTop: 4,
    opacity: 0.8,
  },
  statsContainer: {
    flexDirection: "row",
    marginTop: 6,
  },
  statsItem: {
    flexDirection: "row",
    alignItems: "center",
    marginRight: 10,
  },
  statsText: {
    fontSize: 11,
    fontFamily: FONTS.body,
    marginLeft: 4,
  },
  rightContainer: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 8,
  },
});

// カスタム比較関数を使用してメモ化
export default memo(ListItem, (prevProps, nextProps) => {
  // 曲の主要なプロパティ、関数、表示オプションを比較
  return (
    prevProps.song.id === nextProps.song.id &&
    prevProps.song.title === nextProps.song.title &&
    prevProps.song.author === nextProps.song.author &&
    prevProps.song.image_path === nextProps.song.image_path &&
    prevProps.song.count === nextProps.song.count &&
    prevProps.song.like_count === nextProps.song.like_count &&
    prevProps.song.local_song_path === nextProps.song.local_song_path &&
    prevProps.onPress === nextProps.onPress &&
    prevProps.showStats === nextProps.showStats &&
    prevProps.imageSize === nextProps.imageSize &&
    prevProps.onDelete === nextProps.onDelete &&
    prevProps.testID === nextProps.testID &&
    prevProps.currentPlaylistId === nextProps.currentPlaylistId &&
    prevProps.onOpenMenu === nextProps.onOpenMenu
  );
});
