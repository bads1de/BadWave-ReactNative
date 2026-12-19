import React, { memo, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";
import { Playlist } from "@/types";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { SPRING_CONFIG } from "@/constants";
import { FONTS } from "@/constants/theme";

const PLAYLIST_HORIZONTAL_PADDING = 64;
const PLAYLIST_ASPECT_RATIO = 1.4;

interface PlaylistItemProps {
  playlist: Playlist;
  onPress: (playlist: Playlist) => void;
  /** 親側で事前算出したカード幅。指定時はセル毎の useWindowDimensions 購読を省略する */
  width?: number;
  testID?: string;
}

interface PlaylistItemContentProps {
  playlist: Playlist;
  onPress: (playlist: Playlist) => void;
  width: number;
  testID?: string;
}

function PlaylistItemContent({
  playlist,
  onPress,
  width,
  testID,
}: PlaylistItemContentProps) {
  const colors = useThemeStore((state) => state.colors);
  const itemHeight = width * PLAYLIST_ASPECT_RATIO;

  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePress = useCallback(() => {
    onPress(playlist);
  }, [onPress, playlist]);

  const handlePressIn = () => {
    scale.set(withSpring(0.97, SPRING_CONFIG.default));
  };

  const handlePressOut = () => {
    scale.set(withSpring(1, SPRING_CONFIG.bouncy));
  };

  return (
    <Animated.View style={[styles.wrapper, animatedStyle, { width }]}>
      <TouchableOpacity
        style={[
          styles.container,
          {
            height: itemHeight,
            backgroundColor: colors.card,
            borderColor: colors.border,
          },
        ]}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        activeOpacity={1}
        testID={testID}
      >
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: playlist.image_path }}
            style={styles.image}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={300}
            recyclingKey={String(playlist.id)} // リスト再利用時に前アイテムの画像が残らないようにする
          />
        </View>

        <View style={styles.content}>
          <Text
            style={[styles.title, { color: colors.text }]}
            numberOfLines={2}
          >
            {playlist.title}
          </Text>
          <Text
            style={[styles.author, { color: colors.subText }]}
            numberOfLines={1}
          >
            COLLECTION
          </Text>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

function PlaylistItemWithWindowWidth({
  playlist,
  onPress,
  testID,
}: Omit<PlaylistItemProps, "width">) {
  const { width: windowWidth } = useWindowDimensions();
  const itemWidth = (windowWidth - PLAYLIST_HORIZONTAL_PADDING) / 2;

  return (
    <PlaylistItemContent
      playlist={playlist}
      onPress={onPress}
      width={itemWidth}
      testID={testID}
    />
  );
}

function PlaylistItem({ playlist, onPress, width, testID }: PlaylistItemProps) {
  if (width !== undefined) {
    return (
      <PlaylistItemContent
        playlist={playlist}
        onPress={onPress}
        width={width}
        testID={testID}
      />
    );
  }

  return (
    <PlaylistItemWithWindowWidth
      playlist={playlist}
      onPress={onPress}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  wrapper: {
    margin: 10,
  },
  container: {
    borderRadius: 8, // Less rounded for a more classic look
    overflow: "hidden",
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.4,
    shadowRadius: 15,
    elevation: 8,
  },
  imageContainer: {
    flex: 1,
    position: "relative",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  content: {
    padding: 12,
    backgroundColor: "#171717",
  },
  title: {
    fontSize: 16,
    fontFamily: FONTS.title,
    marginBottom: 4,
    lineHeight: 20,
  },
  author: {
    fontSize: 9,
    fontFamily: FONTS.body,
    letterSpacing: 2,
    opacity: 0.7,
  },
});

export default memo(PlaylistItem, (prevProps, nextProps) => {
  return (
    prevProps.playlist.id === nextProps.playlist.id &&
    prevProps.playlist.title === nextProps.playlist.title &&
    prevProps.playlist.image_path === nextProps.playlist.image_path &&
    prevProps.onPress === nextProps.onPress &&
    prevProps.width === nextProps.width &&
    prevProps.testID === nextProps.testID
  );
});
