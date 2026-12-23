import { useCallback, useMemo } from "react";
import TrackPlayer, {
  RepeatMode,
  useIsPlaying as useNativeIsPlaying,
} from "@rntp/player";
import Song from "@/types";
import { useActiveTrackSync } from "@/hooks/audio/useActiveTrackSync";
import { notifyPlaybackSeek } from "@/hooks/audio/usePlaybackProgress";
import { useAudioStore, useAudioActions } from "@/hooks/stores/useAudioStore";
import {
  usePlayerState,
  useQueueOperations,
  PlayContextType,
  safeAsyncOperation,
} from "@/hooks/audio/TrackPlayer";
import { ensurePlayerSetup } from "@/services/PlayerService";

interface PlaybackActionsParams {
  songs: Song[];
  contextType?: PlayContextType;
  contextId?: string;
  setTrackPlayerIsPlaying: (playing: boolean) => void;
}

function usePlaybackActions({
  songs,
  contextType = null,
  contextId,
  setTrackPlayerIsPlaying,
}: PlaybackActionsParams) {
  const { updateCurrentSongAndState } = useAudioActions();
  const setStoreRepeatMode = useAudioStore((state) => state.setRepeatMode);
  const setStoreShuffle = useAudioStore((state) => state.setShuffle);
  const { updateQueueWithContext, toggleShuffle, updateQueueState } =
    useQueueOperations(setTrackPlayerIsPlaying);

  const handleToggleShuffle = useCallback(async () => {
    const isShuffled = await toggleShuffle();
    setStoreShuffle(isShuffled);
    return isShuffled;
  }, [toggleShuffle, setStoreShuffle]);

  const togglePlayPause = useCallback(
    async (
      song?: Song,
      overrideContextId?: string,
      overrideContextType?: PlayContextType,
    ) => {
      const currentSong = useAudioStore.getState().currentSong;
      if (!song && !currentSong) return;

      const activeContextType = overrideContextType ?? contextType ?? "home";
      const activeContextId = overrideContextId ?? contextId;

      return safeAsyncOperation(async () => {
        await ensurePlayerSetup();
        const isPlaying = TrackPlayer.isPlaying();
        const songId = song?.id;
        const currentSongId = currentSong?.id;
        const isSameSong = songId === currentSongId;
        if (isSameSong || (!song && currentSong)) {
          if (isPlaying) {
            TrackPlayer.pause();
          } else {
            TrackPlayer.play();
          }
          return true;
        }

        if (song) {
          const songIndex = songs.findIndex((s) => s.id === song.id);

          if (songIndex === -1) {
            return false;
          }

          const context = { type: activeContextType, id: activeContextId };

          const updated = await updateQueueWithContext(songs, context, songIndex);
          if (!updated) {
            return false;
          }
          updateCurrentSongAndState(song);
          return true;
        }

        return false;
      }, "再生/一時停止の切り替え中にエラーが発生しました");
    },
    [
      updateQueueWithContext,
      songs,
      updateCurrentSongAndState,
      contextType,
      contextId,
    ],
  );

  const seekTo = useCallback(async (millis: number) => {
    return safeAsyncOperation(async () => {
      await ensurePlayerSetup();
      // v5 の seekTo は秒指定。ラッパーはミリ秒で受け取るため 1000 で除算
      const seconds = millis / 1000;
      TrackPlayer.seekTo(seconds);
      notifyPlaybackSeek(seconds);
      return true;
    }, "シーク中にエラーが発生しました");
  }, []);

  const playNextSong = useCallback(async () => {
    return safeAsyncOperation(async () => {
      await ensurePlayerSetup();
      TrackPlayer.skipToNext();
      TrackPlayer.play();
      return true;
    }, "次の曲の再生中にエラーが発生しました");
  }, []);

  const playPrevSong = useCallback(async () => {
    return safeAsyncOperation(async () => {
      await ensurePlayerSetup();
      TrackPlayer.skipToPrevious();
      TrackPlayer.play();
      return true;
    }, "前の曲の再生中にエラーが発生しました");
  }, []);

  const setRepeat = useCallback(
    async (mode: RepeatMode) => {
      return safeAsyncOperation(async () => {
        await ensurePlayerSetup();
        TrackPlayer.setRepeatMode(mode);
        setStoreRepeatMode(mode);
        return true;
      }, "リピートモードの設定中にエラーが発生しました");
    },
    [setStoreRepeatMode],
  );

  return useMemo(
    () => ({
      updateQueueState,
      togglePlayPause,
      seekTo,
      playNextSong,
      playPrevSong,
      setRepeat,
      setShuffle: handleToggleShuffle,
    }),
    [
      updateQueueState,
      togglePlayPause,
      seekTo,
      playNextSong,
      playPrevSong,
      setRepeat,
      handleToggleShuffle,
    ],
  );
}

/**
 * オーディオプレイヤーの状態管理と操作を行うカスタムフックです。
 * `@rntp/player` と Zustand ストアをラップし、再生、一時停止、
 * 曲の切り替え、シーク、リピート、シャッフルなどの機能を提供します。
 *
 * @param {Song[]} songs - 再生キューの元となる曲のリスト。
 * @param {PlayContextType} [contextType=null] - 再生コンテキストの種類（例: "playlist", "album"）。
 * @param {string} [contextId] - 再生コンテキストのID（例: プレイリストID）。
 * @param {string} [sectionId] - コンテキスト内のセクションID。
 * @returns {{
 *   currentSong: Song | null | undefined,
 *   isPlaying: boolean,
 *   repeatMode: RepeatMode,
 *   shuffle: boolean,
 *   togglePlayPause: (song?: Song, contextId?: string, contextType?: PlayContextType) => Promise<boolean | undefined>,
 *   seekTo: (millis: number) => Promise<boolean | undefined>,
 *   playNextSong: () => Promise<boolean | undefined>,
 *   playPrevSong: () => Promise<boolean | undefined>,
 *   setRepeat: (mode: RepeatMode) => Promise<boolean | undefined>,
 *   setShuffle: () => Promise<boolean>
 * }} オーディオプレイヤーの状態と操作関数を含むオブジェクト。
 *   - `currentSong`: 現在再生中の曲オブジェクト。
 *   - `isPlaying`: 現在再生中かどうかを示す真偽値。
 *   - `repeatMode`: 現在のリピートモード (`Off`, `One`, `All`)。
 *   - `shuffle`: 現在シャッフルモードが有効かどうかを示す真偽値。
 *   - `togglePlayPause`: 曲の再生・一時停止を切り替えます。
 *   - `seekTo`: 指定した再生位置に移動します。
 *   - `playNextSong`: キューの次の曲を再生します。
 *   - `playPrevSong`: キューの前の曲を再生します。
 *   - `setRepeat`: リピートモードを設定します。
 *   - `setShuffle`: シャッフルモードのオン・オフを切り替えます。
 */
export function useAudioPlayer(
  songs: Song[] = [],
  contextType: PlayContextType = null,
  contextId?: string,
) {
  const { songMap } = usePlayerState({ songs });

  // Zustand ストアから状態を取得
  const currentSong = useAudioStore((state) => state.currentSong);
  const repeatMode = useAudioStore((state) => state.repeatMode);
  const shuffle = useAudioStore((state) => state.shuffle);

  // v5 では useIsPlaying() が再生中かどうかを直接返す
  const isPlaying = useNativeIsPlaying();

  const setTrackPlayerIsPlaying = useCallback((playing: boolean) => {
    const currentlyPlaying = TrackPlayer.isPlaying();
    if (playing && !currentlyPlaying) {
      TrackPlayer.play();
    } else if (!playing && currentlyPlaying) {
      TrackPlayer.pause();
    }
  }, []);

  const { updateQueueState, ...playbackControls } = usePlaybackActions({
    songs,
    contextType,
    contextId,
    setTrackPlayerIsPlaying,
  });

  useActiveTrackSync(songMap, updateQueueState);

  // 返却値をメモ化して不要な再計算を防止
  const returnValues = useMemo(
    () => ({
      currentSong,
      isPlaying,
      repeatMode,
      shuffle,
      ...playbackControls,
    }),
    [
      currentSong,
      isPlaying,
      repeatMode,
      shuffle,
      playbackControls,
    ],
  );

  return returnValues;
}

export function useIsPlaying() {
  return useNativeIsPlaying();
}

export function usePlayControls(
  songs: Song[] = [],
  contextType: PlayContextType = null,
  contextId?: string,
) {
  const setTrackPlayerIsPlaying = useCallback((playing: boolean) => {
    const currentlyPlaying = TrackPlayer.isPlaying();
    if (playing && !currentlyPlaying) {
      TrackPlayer.play();
    } else if (!playing && currentlyPlaying) {
      TrackPlayer.pause();
    }
  }, []);

  const { updateQueueState: _updateQueueState, ...playbackControls } =
    usePlaybackActions({
      songs,
      contextType,
      contextId,
      setTrackPlayerIsPlaying,
    });

  void _updateQueueState;

  return playbackControls;
}

export { RepeatMode };
