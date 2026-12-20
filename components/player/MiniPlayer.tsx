import { useEffect, memo } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Dimensions,
} from "react-native";
import MarqueeText from "@/components/common/MarqueeText";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
} from "react-native-reanimated";
import { Image } from "expo-image";
import { Play, Pause } from "lucide-react-native";
import Song, { ThemeColors } from "@/types";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { usePlaybackProgress } from "@/hooks/audio/usePlaybackProgress";
import { ANIMATION_DURATION, SPRING_CONFIG } from "@/constants";
import { FONTS } from "@/constants/theme";

interface MiniPlayerProps {
  currentSong: Song;
  isPlaying: boolean;
  isActive?: boolean;
  onPlayPause: () => void;
  onPress: () => void;
}

const { width } = Dimensions.get("window");

function ModernMiniPlayer({
  currentSong,
  isPlaying,
  isActive = true,
  onPlayPause,
  onPress,
}: MiniPlayerProps) {
  const colors = useThemeStore((state) => state.colors);

  const translateY = useSharedValue(100);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateY.value = withSpring(0, SPRING_CONFIG.gentle);
    opacity.value = withTiming(1, { duration: ANIMATION_DURATION.medium });
  }, [opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  return (
    <Animated.View style={[styles.container, animatedStyle]}>
      <View style={styles.blurContainer}>
        <TouchableOpacity
          style={styles.contentContainer}
          onPress={onPress}
          activeOpacity={0.85}
        >
          {/* Circular Glowing Image */}
          <View style={[styles.imageWrapper, { shadowColor: colors.primary }]}>
            <Image
              source={{ uri: currentSong.image_path }}
              style={styles.image}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          </View>

          <View style={styles.songInfo}>
            <MarqueeText
              text={currentSong.title}
              style={styles.titleContainer}
              speed={0.5}
              withGesture={false}
              fontSize={14}
              fontFamily={FONTS.bold}
            />
            <Text
              style={[styles.author, { color: colors.subText }]}
              numberOfLines={1}
            >
              {currentSong.author}
            </Text>
          </View>

          {/* Premium Circular Play Button */}
          <TouchableOpacity
            style={[styles.playButton, { backgroundColor: colors.primary }]}
            onPress={onPlayPause}
            activeOpacity={0.7}
          >
            {isPlaying ? (
              <Pause size={20} color="#000" fill="#000" />
            ) : (
              <Play
                size={20}
                color="#000"
                fill="#000"
                style={{ marginLeft: 3 }}
              />
            )}
          </TouchableOpacity>
        </TouchableOpacity>

        {/* Floating Glowing Progress Bar */}
        <View style={styles.progressBarContainer}>
          <MiniPlayerProgressBar
            colors={colors}
            isPlaying={isPlaying}
            isActive={isActive}
          />
        </View>
      </View>
    </Animated.View>
  );
}

const MiniPlayerProgressBar = memo(
  ({
    colors,
    isPlaying,
    isActive,
  }: {
    colors: ThemeColors;
    isPlaying: boolean;
    isActive: boolean;
  }) => {
    const { position, duration } = usePlaybackProgress({
      intervalMs: 500,
      enabled: isActive,
      isPlaying,
    });
    const safeDuration =
      Number.isFinite(duration) && duration > 0 ? duration : 0;
    const clampedPosition =
      safeDuration > 0 && Number.isFinite(position)
        ? Math.min(Math.max(position, 0), safeDuration)
        : 0;
    const progressWidth =
      safeDuration > 0 ? (clampedPosition / safeDuration) * (width - 16) : 0;

    return (
      <View
        style={[
          styles.progressBar,
          {
            width: progressWidth,
            backgroundColor: colors.primary,
            shadowColor: colors.primary,
          },
        ]}
      />
    );
  },
);

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 8,
    marginBottom: 8,
    height: 60,
    borderRadius: 30, // Premium Pill Shape
    overflow: "hidden",
    borderWidth: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.6,
    shadowRadius: 20,
    elevation: 8,
    backgroundColor: "rgba(20, 20, 20, 0.65)",
    borderColor: "rgba(255, 255, 255, 0.15)",
  },
  blurContainer: {
    flex: 1,
  },
  contentContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
  },
  imageWrapper: {
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 3,
  },
  image: {
    width: 44,
    height: 44,
    borderRadius: 22, // Circular image
    marginRight: 10,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.1)",
  },
  songInfo: {
    flex: 1,
    justifyContent: "center",
    marginRight: 12,
  },
  titleContainer: {
    height: 20,
  },
  author: {
    fontSize: 11,
    marginTop: 1,
    fontFamily: FONTS.body,
    opacity: 0.9,
  },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  progressBarContainer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: "transparent",
  },
  progressBar: {
    height: "100%",
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
    shadowOpacity: 0.8,
    shadowRadius: 6,
    elevation: 4,
  },
});

export default memo(ModernMiniPlayer, (prevProps, nextProps) => {
  return (
    prevProps.currentSong.id === nextProps.currentSong.id &&
    prevProps.isPlaying === nextProps.isPlaying &&
    prevProps.isActive === nextProps.isActive
  );
});
