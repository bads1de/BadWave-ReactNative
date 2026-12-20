import React, { memo, useCallback } from "react";
import { View, Text, StyleSheet, Dimensions } from "react-native";
import { ImageBackground } from "expo-image";
import { VideoView } from "expo-video";
import { LinearGradient } from "expo-linear-gradient";
import Song from "@/types";
import OnRepeatPlayerControls from "@/components/onRepeat/player/OnRepeatPlayerControls";
import {
  useOnRepeatPlayer,
  useOnRepeatAudioPlayer,
} from "@/hooks/audio/useOnRepeatPlayer";

const { width, height } = Dimensions.get("screen");

interface OnRepeatPlayerItemProps {
  /** 表示する曲 */
  song: Song;
  /** この曲が現在表示されているか */
  isVisible: boolean;
  /** この曲を事前にロードするか（隣接するアイテムなど） */
  isPreloading?: boolean;
  /** フル再生押下時のコールバック（親 OnRepeatPlayer で一元管理） */
  onPlayFull?: (song: Song) => void;
}

const OnRepeatAlbumArt = memo(({ song }: { song: Song }) => (
  <ImageBackground
    source={{ uri: song.image_path }}
    style={styles.albumArt}
    contentFit="cover"
    cachePolicy="memory-disk"
    recyclingKey={song.id}
  >
    <LinearGradient
      colors={["transparent", "rgba(0,0,0,0.3)"]}
      style={styles.albumArtGradient}
    />
  </ImageBackground>
));
OnRepeatAlbumArt.displayName = "OnRepeatAlbumArt";

const OnRepeatVideoMedia = memo(
  ({
    song,
    isVisible,
    isPreloading,
  }: {
    song: Song;
    isVisible: boolean;
    isPreloading: boolean;
  }) => {
    const { player } = useOnRepeatPlayer(song, isVisible, isPreloading);
    return (
      <VideoView
        player={player}
        style={styles.video}
        contentFit="cover"
        nativeControls={false}
      />
    );
  },
);
OnRepeatVideoMedia.displayName = "OnRepeatVideoMedia";

const OnRepeatAudioMedia = memo(
  ({
    song,
    isVisible,
    isPreloading,
  }: {
    song: Song;
    isVisible: boolean;
    isPreloading: boolean;
  }) => {
    useOnRepeatAudioPlayer(song, isVisible, isPreloading);
    return <OnRepeatAlbumArt song={song} />;
  },
);
OnRepeatAudioMedia.displayName = "OnRepeatAudioMedia";

/**
 * OnRepeat Player の個別アイテムコンポーネント
 * isVisible || isPreloading の範囲内のみネイティブプレイヤーを生成し、
 * 動画なし曲では音声プレイヤー 1 個のみ確保する。
 */
function OnRepeatPlayerItem({
  song,
  isVisible,
  isPreloading = false,
  onPlayFull,
}: OnRepeatPlayerItemProps) {
  const shouldMountPlayer = isVisible || isPreloading;
  const hasVideo = Boolean(song.video_path);

  const handlePlayFull = useCallback(() => {
    onPlayFull?.(song);
  }, [onPlayFull, song]);

  return (
    <View style={styles.container}>
      {/* 背景: アルバムアートのブラー */}
      <ImageBackground
        source={{ uri: song.image_path }}
        style={styles.backgroundImage}
        contentFit="cover"
        blurRadius={30}
        cachePolicy="memory-disk"
        recyclingKey={song.id}
      >
        <View style={styles.darkOverlay} />
      </ImageBackground>

      {/* メインコンテンツ */}
      <View style={styles.content}>
        {/* 動画/画像エリア */}
        <View style={styles.mediaContainer}>
          {shouldMountPlayer ? (
            hasVideo ? (
              <OnRepeatVideoMedia
                song={song}
                isVisible={isVisible}
                isPreloading={isPreloading}
              />
            ) : (
              <OnRepeatAudioMedia
                song={song}
                isVisible={isVisible}
                isPreloading={isPreloading}
              />
            )
          ) : (
            <OnRepeatAlbumArt song={song} />
          )}
        </View>

        {/* 曲情報 */}
        <View style={styles.songInfo}>
          <Text style={styles.title} numberOfLines={2}>
            {song.title}
          </Text>
          <Text style={styles.author} numberOfLines={1}>
            {song.author}
          </Text>
        </View>

        {/* プログレスバー */}
        <View style={styles.progressContainer}>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: "30%" }]} />
          </View>
        </View>

        {/* アクションボタン */}
        <OnRepeatPlayerControls song={song} onPlayFull={handlePlayFull} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width,
    height,
    backgroundColor: "#000",
  },
  backgroundImage: {
    position: "absolute",
    width: "100%",
    height: "100%",
  },
  darkOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  content: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 80,
    paddingBottom: 100,
  },
  mediaContainer: {
    width: width - 48,
    height: width - 48,
    borderRadius: 16,
    overflow: "hidden",
    marginBottom: 32,
    elevation: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
  },
  video: {
    width: "100%",
    height: "100%",
  },
  albumArt: {
    width: "100%",
    height: "100%",
  },
  albumArtGradient: {
    ...StyleSheet.absoluteFill,
  },
  songInfo: {
    alignItems: "center",
    marginBottom: 24,
  },
  title: {
    color: "#fff",
    fontSize: 28,
    fontWeight: "bold",
    textAlign: "center",
    marginBottom: 8,
    textShadowColor: "rgba(0, 0, 0, 0.75)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 5,
  },
  author: {
    color: "rgba(255, 255, 255, 0.8)",
    fontSize: 18,
    textAlign: "center",
    textShadowColor: "rgba(0, 0, 0, 0.75)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  progressContainer: {
    width: "100%",
    paddingHorizontal: 20,
    marginBottom: 24,
  },
  progressBar: {
    width: "100%",
    height: 4,
    backgroundColor: "rgba(255,255,255,0.3)",
    borderRadius: 2,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#a78bfa",
    borderRadius: 2,
  },
});

export default memo(OnRepeatPlayerItem, (prevProps, nextProps) => {
  return (
    prevProps.song.id === nextProps.song.id &&
    prevProps.isVisible === nextProps.isVisible &&
    prevProps.isPreloading === nextProps.isPreloading &&
    prevProps.onPlayFull === nextProps.onPlayFull
  );
});
