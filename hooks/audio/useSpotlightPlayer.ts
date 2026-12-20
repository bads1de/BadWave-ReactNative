import { useVideoPlayer, VideoPlayer, VideoSource } from "expo-video";
import { useEffect, useRef } from "react";
import {
  createCachedVideoSource,
  PREVIEW_BUFFER_OPTIONS,
} from "@/lib/audio/videoPlayerConfig";

function setupSpotlightPlayer(player: VideoPlayer, isVisible: boolean): void {
  player.loop = true;
  player.bufferOptions = PREVIEW_BUFFER_OPTIONS;
  // 初期状態では再生しない（isVisible が true の場合のみ再生）
  if (!isVisible) {
    player.pause();
  }
}

/**
 * スポットライト専用のビデオプレイヤーを管理するためのカスタムフック。
 * スポットライトの表示状態に基づいてビデオの再生を制御し、ループ再生を有効にします。
 *
 * @param source 再生するビデオソース。
 * @param isVisible スポットライトが現在表示されているかどうかを示すブーリアン値。
 * @returns useVideoPlayer からのビデオプレイヤーインスタンス。
 */
export const useSpotlightPlayer = (source: VideoSource, isVisible: boolean) => {
  // isVisibleの現在値をrefで保持（setup関数内からアクセスするため）
  const isVisibleRef = useRef(isVisible);

  useEffect(() => {
    isVisibleRef.current = isVisible;
  }, [isVisible]);

  const resolvedSource =
    typeof source === "string" ? createCachedVideoSource(source) : source;

  // setup関数でプレイヤーの初期設定を行う
  const player = useVideoPlayer(resolvedSource, (p) => {
    setupSpotlightPlayer(p, isVisibleRef.current);
  });

  useEffect(() => {
    // スポットライトの表示状態に基づいてビデオを再生または一時停止します。
    if (isVisible) {
      player.play();
    } else {
      player.pause();
    }
  }, [isVisible, player]);

  return player;
};
