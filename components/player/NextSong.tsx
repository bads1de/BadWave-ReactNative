import React, { useEffect, useMemo, memo } from "react";
import { Text, View, StyleSheet } from "react-native";
import { Image } from "expo-image";
import TrackPlayer, {
  useActiveMediaItem,
  RepeatMode,
  type MediaItem,
} from "@rntp/player";
import { SkipForward, Shuffle } from "lucide-react-native";
import { useThemeStore } from "@/hooks/stores/useThemeStore";
import { FONTS } from "@/constants/theme";
import MarqueeText from "@/components/common/MarqueeText";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";

function resolveNextTrackFromQueue(
  queue: MediaItem[],
  activeMediaId: string | null,
  activeIndexHint: number | null,
  repeatMode: RepeatMode,
  shuffle: boolean,
): MediaItem | null {
  // シャッフルモード時は次の曲を表示しない（単曲リピートを除く）
  if (shuffle && repeatMode !== RepeatMode.One) {
    return null;
  }

  if (!activeMediaId || queue.length === 0) {
    return null;
  }

  // 重複曲IDを含むプレイリストでも正しい再生位置を使うため、一致する場合は activeIndex を優先する
  const currentIndex =
    activeIndexHint !== null &&
    activeIndexHint >= 0 &&
    activeIndexHint < queue.length &&
    queue[activeIndexHint]?.mediaId === activeMediaId
      ? activeIndexHint
      : queue.findIndex((item) => item.mediaId === activeMediaId);
  if (currentIndex === -1) {
    return null;
  }

  switch (repeatMode) {
    case RepeatMode.One:
      return queue[currentIndex] ?? null;

    case RepeatMode.All: {
      const nextTrackIndex =
        currentIndex + 1 >= queue.length ? 0 : currentIndex + 1;
      return queue[nextTrackIndex] ?? null;
    }

    case RepeatMode.Off:
    default: {
      const nextTrackIndex = currentIndex + 1;
      if (nextTrackIndex >= queue.length) {
        return null;
      }
      return queue[nextTrackIndex] ?? null;
    }
  }
}

/**
 * 次の曲を表示するコンポーネント
 * 同期ブロック呼び出しの TrackPlayer.getQueue() を使わず、
 * JS 側 useQueueStore.queue と activeTrack?.mediaId から算出する。
 * @returns {React.ReactElement | null} 次の曲の表示
 */
function NextSong() {
  const activeTrack = useActiveMediaItem();
  const activeMediaId = activeTrack?.mediaId ?? null;
  const queue = useQueueStore((state) => state.queue);
  const colors = useThemeStore((state) => state.colors);

  // Zustandから直接最小限の状態を購読
  const repeatMode = useAudioStore((state) => state.repeatMode);
  const shuffle = useAudioStore((state) => state.shuffle);

  const nextSong = useMemo(() => {
    let activeIndexHint: number | null = null;
    if (activeMediaId && queue.length > 0) {
      try {
        activeIndexHint = TrackPlayer.getActiveMediaItemIndex();
      } catch {
        activeIndexHint = null;
      }
    }
    return resolveNextTrackFromQueue(
      queue,
      activeMediaId,
      activeIndexHint,
      repeatMode,
      shuffle,
    );
  }, [queue, activeMediaId, repeatMode, shuffle]);

  const nextArtworkUri =
    typeof nextSong?.artworkUrl === "string" ? nextSong.artworkUrl : undefined;

  useEffect(() => {
    if (nextArtworkUri) {
      Image.prefetch([nextArtworkUri]).catch(() => {
        // プリフェッチ失敗はサイレントに無視
      });
    }
  }, [nextArtworkUri]);

  if (!nextSong && !shuffle) {
    return null;
  }

  const isShuffleMode = shuffle && repeatMode !== RepeatMode.One;
  const accent = colors.primaryLight ?? colors.primary;

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        {isShuffleMode ? (
          <Shuffle size={17} color={accent} strokeWidth={1.8} />
        ) : (
          <SkipForward size={18} color={accent} strokeWidth={1.8} />
        )}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          {repeatMode === RepeatMode.One
            ? "Repeating"
            : isShuffleMode
              ? "Shuffle Mode"
              : "Up Next"}
        </Text>
      </View>

      <View style={styles.card}>
        {isShuffleMode ? (
          <>
            <View style={[styles.shuffleTile, { backgroundColor: colors.glow }]}>
              <Shuffle size={22} color="#fff" strokeWidth={1.8} />
            </View>
            <Text style={[styles.shuffleText, { color: colors.subText }]}>
              Music will be played randomly
            </Text>
          </>
        ) : (
          <>
            <Image
              source={{ uri: nextArtworkUri }}
              style={styles.artwork}
              cachePolicy="memory-disk"
              contentFit="cover"
              transition={200}
            />
            <View style={styles.songInfo}>
              <MarqueeText
                text={nextSong?.title || ""}
                speed={0.3}
                fontSize={16}
                fontFamily={FONTS.semibold}
                style={styles.title}
              />
              <Text
                style={[styles.artist, { color: colors.subText }]}
                numberOfLines={1}
              >
                {nextSong?.artist}
              </Text>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: FONTS.title,
    letterSpacing: 0.4,
  },
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    borderRadius: 16,
    padding: 12,
  },
  artwork: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.06)",
  },
  songInfo: {
    marginLeft: 14,
    flex: 1,
    justifyContent: "center",
  },
  title: {
    marginBottom: 4,
  },
  artist: {
    fontSize: 13,
    fontFamily: FONTS.body,
  },
  shuffleTile: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  shuffleText: {
    marginLeft: 14,
    fontSize: 14,
    fontFamily: FONTS.body,
  },
});

export default memo(NextSong);
