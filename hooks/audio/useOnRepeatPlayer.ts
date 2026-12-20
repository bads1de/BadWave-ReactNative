import { useEffect, useRef, type MutableRefObject } from "react";
import { useVideoPlayer, VideoPlayer } from "expo-video";
import Song from "@/types";
import { useOnRepeatStore } from "@/hooks/stores/useOnRepeatStore";
import { useAppState } from "@/hooks/common/useAppState";
import {
  createCachedVideoSource,
  PREVIEW_BUFFER_OPTIONS,
} from "@/lib/audio/videoPlayerConfig";

function setPlayerCurrentTime(
  player: VideoPlayer | null | undefined,
  currentTime: number,
): void {
  if (player) {
    player.currentTime = currentTime;
  }
}

function setupOnRepeatVideoPlayer(
  player: VideoPlayer,
  shouldPlay: boolean,
): void {
  player.loop = true;
  player.muted = true; // 動画は常に無音
  player.keepScreenOnWhilePlaying = false;
  player.bufferOptions = PREVIEW_BUFFER_OPTIONS;
  if (!shouldPlay) {
    player.pause();
  }
}

function setupOnRepeatAudioPlayer(
  player: VideoPlayer,
  shouldPlay: boolean,
): void {
  player.loop = true;
  player.keepScreenOnWhilePlaying = false;
  player.bufferOptions = PREVIEW_BUFFER_OPTIONS;
  if (!shouldPlay) {
    player.pause();
  }
}

function syncPlayback(
  shouldPlay: boolean,
  audioPlayer: VideoPlayer | null | undefined,
  videoPlayer?: VideoPlayer | null | undefined,
): void {
  if (shouldPlay) {
    videoPlayer?.play();
    audioPlayer?.play();
  } else {
    videoPlayer?.pause();
    audioPlayer?.pause();
  }
}

function useShouldPlay(isVisible: boolean): {
  shouldPlay: boolean;
  shouldPlayRef: MutableRefObject<boolean>;
} {
  const appState = useAppState();
  const shouldPlay = isVisible && appState === "active";
  const shouldPlayRef = useRef(shouldPlay);

  useEffect(() => {
    shouldPlayRef.current = shouldPlay;
  }, [shouldPlay]);

  return { shouldPlay, shouldPlayRef };
}

/**
 * 音声・動画プレイヤーの開始位置シーク・ロード待機（sourceLoad / statusChange）・
 * AppState 連動の再生/停止を一元管理する内部フック。
 */
function useOnRepeatMediaSync(
  songId: string,
  isVisible: boolean,
  isPreloading: boolean,
  shouldPlay: boolean,
  shouldPlayRef: MutableRefObject<boolean>,
  audioPlayer: VideoPlayer | null | undefined,
  videoPlayer?: VideoPlayer | null | undefined,
) {
  const startPercentage = useOnRepeatStore(
    (state) => state.startPercentages[songId],
  );

  const hasSeekedRef = useRef(false);
  const prevSongIdRef = useRef<string | null>(songId);

  // 曲が変わったらシーク済みフラグをリセット
  useEffect(() => {
    if (prevSongIdRef.current !== songId) {
      hasSeekedRef.current = false;
      prevSongIdRef.current = songId;
    }
  }, [songId]);

  // イベント駆動のプリフェッチ・シーク処理（200ms ポーリング撤廃）
  useEffect(() => {
    if (startPercentage === undefined) return;
    if (!(isVisible || isPreloading) || !audioPlayer || hasSeekedRef.current) {
      return;
    }

    const trySeek = (reportedDuration?: number): boolean => {
      if (hasSeekedRef.current) return true;
      const duration =
        typeof reportedDuration === "number" && reportedDuration > 0
          ? reportedDuration
          : audioPlayer.duration;

      if (duration && duration > 0) {
        const seekPosition = duration * startPercentage;
        setPlayerCurrentTime(videoPlayer, seekPosition);
        setPlayerCurrentTime(audioPlayer, seekPosition);
        hasSeekedRef.current = true;

        if (shouldPlayRef.current) {
          syncPlayback(true, audioPlayer, videoPlayer);
        }
        return true;
      }
      return false;
    };

    if (trySeek()) return;

    if (typeof audioPlayer.addListener !== "function") {
      return;
    }

    const subscriptions: { remove: () => void }[] = [];

    const sourceLoadSub = audioPlayer.addListener("sourceLoad", (payload) => {
      trySeek(payload?.duration);
    });
    if (sourceLoadSub && typeof sourceLoadSub.remove === "function") {
      subscriptions.push(sourceLoadSub);
    }

    const statusChangeSub = audioPlayer.addListener(
      "statusChange",
      (payload) => {
        if (payload?.status === "readyToPlay") {
          trySeek();
        } else if (payload?.status === "error") {
          console.error("OnRepeat media load error:", payload?.error);
          syncPlayback(false, audioPlayer, videoPlayer);
        }
      },
    );
    if (statusChangeSub && typeof statusChangeSub.remove === "function") {
      subscriptions.push(statusChangeSub);
    }

    return () => {
      subscriptions.forEach((sub) => sub.remove());
    };
  }, [
    songId,
    isVisible,
    isPreloading,
    shouldPlayRef,
    videoPlayer,
    audioPlayer,
    startPercentage,
  ]);

  // 表示状態・AppState に連動した再生/一時停止制御（BG 音声リーク防止）
  useEffect(() => {
    if (shouldPlay) {
      if (hasSeekedRef.current) {
        syncPlayback(true, audioPlayer, videoPlayer);
      }
    } else {
      syncPlayback(false, audioPlayer, videoPlayer);
    }
  }, [shouldPlay, videoPlayer, audioPlayer]);
}

/**
 * 動画なし曲向けの OnRepeat 音声プレイヤーフック（ネイティブプレイヤー 1 個のみ生成）。
 */
export const useOnRepeatAudioPlayer = (
  song: Song,
  isVisible: boolean,
  isPreloading: boolean = false,
) => {
  const { shouldPlay, shouldPlayRef } = useShouldPlay(isVisible);
  const audioSource =
    isVisible || isPreloading ? createCachedVideoSource(song.song_path) : null;

  const audioPlayer = useVideoPlayer(audioSource, (p) => {
    setupOnRepeatAudioPlayer(p, shouldPlayRef.current);
  });

  useOnRepeatMediaSync(
    song.id,
    isVisible,
    isPreloading,
    shouldPlay,
    shouldPlayRef,
    audioPlayer,
    null,
  );

  return {
    audioPlayer,
  };
};

/**
 * 動画あり曲向けの OnRepeat 動画＋音声プレイヤーフック。
 */
export const useOnRepeatPlayer = (
  song: Song,
  isVisible: boolean,
  isPreloading: boolean = false,
) => {
  const hasVideo = !!song.video_path;
  const { shouldPlay, shouldPlayRef } = useShouldPlay(isVisible);

  const videoSource =
    hasVideo && (isVisible || isPreloading)
      ? createCachedVideoSource(song.video_path)
      : null;
  const videoPlayer = useVideoPlayer(videoSource, (p) => {
    setupOnRepeatVideoPlayer(p, shouldPlayRef.current);
  });

  const audioSource =
    isVisible || isPreloading ? createCachedVideoSource(song.song_path) : null;
  const audioPlayer = useVideoPlayer(audioSource, (p) => {
    setupOnRepeatAudioPlayer(p, shouldPlayRef.current);
  });

  useOnRepeatMediaSync(
    song.id,
    isVisible,
    isPreloading,
    shouldPlay,
    shouldPlayRef,
    audioPlayer,
    videoPlayer,
  );

  return {
    player: videoPlayer,
    audioPlayer,
    hasVideo,
  };
};
