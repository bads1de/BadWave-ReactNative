import React, { memo } from "react";
import { View, Text, StyleSheet } from "react-native";
import Slider from "@react-native-community/slider";
import { formatTime } from "@/lib/utils/formatTime";
import { useIsPlaying } from "@rntp/player";
import {
  notifyPlaybackSeek,
  usePlaybackProgress,
} from "@/hooks/audio/usePlaybackProgress";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { FONTS } from "@/constants/theme";

interface PlayerProgressProps {
  onSeek: (millis: number) => void;
  isPlaying?: boolean;
  isActive?: boolean;
}

/**
 * プレーヤーの進捗バーコンポーネント
 * 再生位置の更新による再レンダリングをこのコンポーネント内に閉じ込める
 */
const PlayerProgress = memo(
  ({ onSeek, isPlaying, isActive = true }: PlayerProgressProps) => {
    const nativeIsPlaying = useIsPlaying();
    const effectiveIsPlaying = isPlaying ?? nativeIsPlaying;
    const { position, duration } = usePlaybackProgress({
      intervalMs: 200,
      enabled: isActive,
      isPlaying: effectiveIsPlaying,
    });

    const colors = useThemeStore((state) => state.colors);

    // duration が未確定の間（prepare 前）は ExoPlayer が TIME_UNSET（負の巨大値）を返すため、
    // 不正値を 0 に丸めてスライダーと時間表示が壊れないようにする
    const safeDuration =
      Number.isFinite(duration) && duration > 0 ? duration : 0;

    const handleSeek = (value: number) => {
      notifyPlaybackSeek(value / 1000);
      onSeek(value);
    };

    const accent = colors.primaryLight ?? colors.primary;

    return (
      <>
        <Slider
          style={styles.slider}
          minimumValue={0}
          // usePlaybackProgress は秒単位で返すため、ミリ秒に変換して扱う
          maximumValue={safeDuration * 1000}
          value={position * 1000}
          onSlidingComplete={handleSeek}
          minimumTrackTintColor={accent}
          maximumTrackTintColor="rgba(255, 255, 255, 0.15)"
          thumbTintColor={accent}
          testID="seek-slider"
        />
        <View style={styles.timeContainer}>
          <Text style={[styles.timeText, { color: colors.subText }]}>
            {formatTime(position * 1000)}
          </Text>
          <Text style={[styles.timeText, { color: colors.subText }]}>
            {formatTime(safeDuration * 1000)}
          </Text>
        </View>
      </>
    );
  },
);

PlayerProgress.displayName = "PlayerProgress";

const styles = StyleSheet.create({
  slider: {
    width: "100%",
    height: 32,
  },
  timeContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: -6,
    paddingHorizontal: 2,
  },
  timeText: {
    fontSize: 11,
    fontFamily: FONTS.semibold,
    letterSpacing: 0.8,
    opacity: 0.85,
  },
});

export default PlayerProgress;
