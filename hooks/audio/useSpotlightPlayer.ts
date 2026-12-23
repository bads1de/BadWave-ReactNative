import { useVideoPlayer, VideoPlayer, VideoSource } from "expo-video";
import { useEffect, useMemo, useRef } from "react";
import { useAppState } from "@/hooks/common/useAppState";
import {
  createCachedVideoSource,
  PREVIEW_BUFFER_OPTIONS,
} from "@/lib/audio/videoPlayerConfig";

function setupSpotlightPlayer(player: VideoPlayer, shouldPlay: boolean): void {
  player.loop = true;
  player.keepScreenOnWhilePlaying = false;
  player.bufferOptions = PREVIEW_BUFFER_OPTIONS;
  // 初期状態では再生しない（shouldPlay が true の場合のみ再生）
  if (!shouldPlay) {
    player.pause();
  }
}

/**
 * スポットライト専用のビデオプレイヤーを管理するためのカスタムフック。
 * スポットライトの表示状態およびアプリのフォアグラウンド状態に基づいてビデオの再生を制御し、ループ再生を有効にします。
 *
 * @param source 再生するビデオソース。
 * @param isVisible スポットライトが現在表示されているかどうかを示すブーリアン値。
 * @returns useVideoPlayer からのビデオプレイヤーインスタンス。
 */
export const useSpotlightPlayer = (source: VideoSource, isVisible: boolean) => {
  const appState = useAppState();
  const shouldPlay = isVisible && appState === "active";

  // shouldPlay の現在値を ref で保持（setup 関数内からアクセスするため）
  const shouldPlayRef = useRef(shouldPlay);

  useEffect(() => {
    shouldPlayRef.current = shouldPlay;
  }, [shouldPlay]);

  const resolvedSource = useMemo(
    () =>
      typeof source === "string" ? createCachedVideoSource(source) : source,
    [source],
  );

  // setup関数でプレイヤーの初期設定を行う
  const player = useVideoPlayer(resolvedSource, (p) => {
    setupSpotlightPlayer(p, shouldPlayRef.current);
  });

  useEffect(() => {
    // 表示状態かつフォアグラウンド時のみビデオを再生する
    if (shouldPlay) {
      player.play();
    } else {
      player.pause();
    }
  }, [shouldPlay, player]);

  return player;
};
