import { useCallback, useMemo } from "react";
import TrackPlayer from "@rntp/player";
import Song from "@/types";
import { PlayContext, QueueState } from "@/hooks/audio/TrackPlayer/types";
import {
  convertToTracks,
  safeAsyncOperation,
  shuffleArray,
} from "@/hooks/audio/TrackPlayer/utils";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { ensurePlayerSetup } from "@/services/PlayerService";

let queueUpdateGeneration = 0;

function nextQueueUpdateGeneration(): number {
  queueUpdateGeneration += 1;
  return queueUpdateGeneration;
}

function isLatestQueueUpdateGeneration(generation: number): boolean {
  return generation === queueUpdateGeneration;
}

function buildSongMap(songs: Song[]): Record<string, Song> {
  const map: Record<string, Song> = {};
  for (const song of songs) {
    if (song?.id) {
      map[song.id] = song;
    }
  }
  return map;
}

/**
 * 現在の曲より後ろのトラックをすべてキューから削除する
 * (v4 の TrackPlayer.removeUpcomingTracks 相当のヘルパー)
 * JS 側ストアにキュー長がある場合は同期ブロック呼び出しの TrackPlayer.getQueue() を回避する。
 */
function removeUpcomingTracks(knownQueueLength?: number): void {
  const activeIndex = TrackPlayer.getActiveMediaItemIndex();
  const queueLength =
    knownQueueLength ?? useQueueStore.getState().queue.length;
  if (
    activeIndex === null ||
    activeIndex < 0 ||
    activeIndex >= queueLength
  ) {
    return;
  }
  if (activeIndex + 1 < queueLength) {
    TrackPlayer.removeMediaItems(activeIndex + 1, queueLength);
  }
}

/**
 * プレイヤーの状態管理を行うカスタムフック
 */
export function usePlayerState({ songs }: { songs: Song[] }) {
  // 曲のIDをキーとする曲データマップを作成
  return useMemo(() => {
    const songMap: Record<string, Song> = {};

    songs.forEach((song) => {
      songMap[song.id] = song;
    });

    return { songMap };
  }, [songs]);
}

/**
 * キュー操作フック
 */
export function useQueueOperations(setIsPlaying: (isPlaying: boolean) => void) {
  // キューの状態更新関数のみを取得
  const setQueueState = useQueueStore((state) => state.setQueueState);
  const resetQueueState = useQueueStore((state) => state.resetQueueState);

  /**
   * キューの状態を安全に取得する
   */
  const getQueueState = useCallback(() => {
    // ストアの現在の状態を返す
    const {
      setQueueState: _,
      resetQueueState: __,
      ...state
    } = useQueueStore.getState();
    return state;
  }, []);

  /**
   * キューの状態を安全に更新する
   */
  const updateQueueState = useCallback(
    (updater: (state: QueueState) => Partial<QueueState>) => {
      setQueueState(updater);
    },
    [setQueueState],
  );

  /**
   * キューをシャッフルする
   */
  const shuffleQueue = useCallback(async () => {
    const handleError = () => setIsPlaying(false);

    return safeAsyncOperation(
      async () => {
        const generation = nextQueueUpdateGeneration();
        await ensurePlayerSetup();
        if (!isLatestQueueUpdateGeneration(generation)) {
          return false;
        }

        const currentTrack = TrackPlayer.getActiveMediaItem();
        if (!currentTrack) {
          return false;
        }

        // JS 側ストアを参照し、空の場合はネイティブキューの同期取得を行わず中断する
        const queue = getQueueState().queue;
        if (queue.length === 0) {
          return false;
        }

        // activeIndex が不正な状態でネイティブキューへ追記すると乖離するため中断する
        const activeIndex = TrackPlayer.getActiveMediaItemIndex();
        if (
          activeIndex === null ||
          activeIndex < 0 ||
          activeIndex >= queue.length
        ) {
          return false;
        }

        updateQueueState(() => ({ originalQueue: [...queue] }));

        // 重複 mediaId を誤削除しないよう activeIndex の 1 件のみを除外してシャッフル
        const activeTrackItem = queue[activeIndex];
        const remainingTracks = queue.filter(
          (_, index) => index !== activeIndex,
        );

        // シャッフルする
        const shuffledTracks = shuffleArray(remainingTracks);

        // キューをクリアして再構築（activeIndex より前と後の両方を除去）
        removeUpcomingTracks(queue.length);
        if (activeIndex > 0) {
          TrackPlayer.removeMediaItems(0, activeIndex);
        }
        TrackPlayer.addMediaItems(shuffledTracks);

        // シャッフルされたキューを保存
        const newQueue = [activeTrackItem, ...shuffledTracks];

        // キューの状態を更新
        updateQueueState(() => ({
          queue: newQueue,
          activeIndex: 0,
          isShuffleEnabled: true,
        }));

        return true;
      },
      "キューのシャッフル中にエラーが発生しました",
      handleError,
    );
  }, [getQueueState, setIsPlaying, updateQueueState]);

  /**
   * シャッフルを解除して元のキュー順序に戻す
   */
  const unshuffleQueue = useCallback(async () => {
    const handleError = () => setIsPlaying(false);

    return safeAsyncOperation(
      async () => {
        const generation = nextQueueUpdateGeneration();
        await ensurePlayerSetup();
        if (!isLatestQueueUpdateGeneration(generation)) {
          return false;
        }

        const currentTrack = TrackPlayer.getActiveMediaItem();
        const currentQueueState = getQueueState();

        if (!currentTrack || currentQueueState.originalQueue.length === 0) {
          return false;
        }

        const activeIndex = TrackPlayer.getActiveMediaItemIndex();
        // 重複 mediaId の出現位置を正確に復元するため、まずシャッフル時に保持した要素参照で検索する
        const activeQueueTrack =
          activeIndex !== null &&
          activeIndex >= 0 &&
          activeIndex < currentQueueState.queue.length
            ? currentQueueState.queue[activeIndex]
            : undefined;
        let currentIndex = activeQueueTrack
          ? currentQueueState.originalQueue.indexOf(activeQueueTrack)
          : -1;
        if (currentIndex === -1) {
          currentIndex = currentQueueState.originalQueue.findIndex(
            (track) => track.mediaId === currentTrack.mediaId,
          );
        }

        // 現在の曲が見つからなかった場合は何もしない
        if (currentIndex === -1) {
          return false;
        }

        // 現在の曲より後の曲をキューに追加
        const currentOriginalTrack =
          currentQueueState.originalQueue[currentIndex];
        const remainingTracks = currentQueueState.originalQueue.slice(
          currentIndex + 1,
        );

        // キューをクリアして再構築（activeIndex より前と後の両方を除去して JS ストアと整合させる）
        removeUpcomingTracks(
          currentQueueState.queue.length > 0
            ? currentQueueState.queue.length
            : undefined,
        );
        if (activeIndex !== null && activeIndex > 0) {
          TrackPlayer.removeMediaItems(0, activeIndex);
        }
        TrackPlayer.addMediaItems(remainingTracks);

        // キューの状態を更新（要素参照を維持）
        const newQueue = [currentOriginalTrack, ...remainingTracks];
        updateQueueState(() => ({
          queue: newQueue,
          activeIndex: 0,
          isShuffleEnabled: false,
        }));

        return true;
      },
      "シャッフル解除中にエラーが発生しました",
      handleError,
    );
  }, [getQueueState, setIsPlaying, updateQueueState]);

  /**
   * シャッフル状態を切り替える
   */
  const toggleShuffle = useCallback(async () => {
    const currentQueueState = getQueueState();

    if (currentQueueState.isShuffleEnabled) {
      const result = await unshuffleQueue();
      return result === true ? false : currentQueueState.isShuffleEnabled;
    } else {
      const result = await shuffleQueue();
      return result === true ? true : currentQueueState.isShuffleEnabled;
    }
  }, [getQueueState, shuffleQueue, unshuffleQueue]);

  /**
   * 新しいコンテキストでキューを完全に更新する
   */
  const updateQueueWithContext = useCallback(
    async (songs: Song[], context: PlayContext, startIndex: number = 0) => {
      const handleError = () => setIsPlaying(false);

      return safeAsyncOperation(
        async () => {
          if (songs.length === 0) {
            return false;
          }

          const generation = nextQueueUpdateGeneration();

          // プレイヤー初期化とトラック変換を並列実行
          const [, tracks] = await Promise.all([
            ensurePlayerSetup(),
            convertToTracks(songs),
          ]);

          if (!isLatestQueueUpdateGeneration(generation)) {
            return false;
          }

          // 開始インデックスを安全な範囲に丸める
          const safeStartIndex =
            startIndex > 0 && startIndex < tracks.length ? startIndex : 0;

          // キューを置き換えて指定インデックスから再生準備する。
          // setMediaItems は「クリア + 追加 + 位置リセット + prepare」を一括で行う。
          // v4 系の clear() + addMediaItems() では Media3 プレイヤーが IDLE のままとなり、
          // 続く play() が no-op になる（再生されない・duration 未確定）ため使用しない。
          TrackPlayer.setMediaItems(tracks, safeStartIndex);
          useAudioStore.getState().setShuffle(false);

          // コンテキスト情報・キュー順序・JS 側 Song マップを更新
          updateQueueState(() => ({
            context,
            originalQueue: tracks,
            queue: tracks,
            songMap: buildSongMap(songs),
            currentSongId: tracks[safeStartIndex]?.mediaId || null,
            activeIndex: safeStartIndex,
            isShuffleEnabled: false,
          }));

          // 再生開始
          TrackPlayer.play();
          setIsPlaying(true);

          return true;
        },
        "キューの更新中にエラーが発生しました",
        handleError,
      );
    },
    [setIsPlaying, updateQueueState],
  );

  /**
   * キューに曲を追加する
   */
  const addToQueue = useCallback(
    async (songs: Song[], insertBeforeIndex?: number) => {
      return safeAsyncOperation(async () => {
        if (songs.length === 0) {
          return false;
        }

        const generation = queueUpdateGeneration;

        const [, tracks] = await Promise.all([
          ensurePlayerSetup(),
          convertToTracks(songs),
        ]);

        if (!isLatestQueueUpdateGeneration(generation)) {
          return false;
        }

        const baseLength = useQueueStore.getState().queue.length;
        const clampedIndex =
          insertBeforeIndex !== undefined
            ? Math.max(0, Math.min(insertBeforeIndex, baseLength))
            : undefined;

        if (clampedIndex !== undefined) {
          TrackPlayer.insertMediaItems(clampedIndex, tracks);
        } else {
          TrackPlayer.addMediaItems(tracks);
        }

        // JS 側ストアでキュー順序と songMap を更新（同期 TrackPlayer.getQueue() を回避）
        const addedSongMap = buildSongMap(songs);
        updateQueueState((prevState) => {
          const baseQueue = prevState.queue;
          const safeIdx =
            clampedIndex !== undefined
              ? Math.max(0, Math.min(clampedIndex, baseQueue.length))
              : undefined;
          const nextQueue =
            safeIdx !== undefined
              ? [
                  ...baseQueue.slice(0, safeIdx),
                  ...tracks,
                  ...baseQueue.slice(safeIdx),
                ]
              : [...baseQueue, ...tracks];

          const nextActiveIndex =
            prevState.activeIndex !== null &&
            prevState.activeIndex >= 0 &&
            safeIdx !== undefined &&
            safeIdx <= prevState.activeIndex
              ? prevState.activeIndex + tracks.length
              : prevState.activeIndex;

          return {
            queue: nextQueue,
            activeIndex: nextActiveIndex,
            // シャッフル有効時は元の順序を保持したまま追加分だけ末尾へ積む
            originalQueue: prevState.isShuffleEnabled
              ? [...prevState.originalQueue, ...tracks]
              : [...nextQueue],
            songMap: { ...prevState.songMap, ...addedSongMap },
          };
        });

        return true;
      }, "キューに曲を追加中にエラーが発生しました");
    },
    [updateQueueState],
  );

  /**
   * 現在のコンテキスト情報を取得
   */
  const getCurrentContext = useCallback(() => {
    return getQueueState().context;
  }, [getQueueState]);

  /**
   * キューの状態をリセットする
   */
  const resetQueue = useCallback(async () => {
    return safeAsyncOperation(async () => {
      const generation = nextQueueUpdateGeneration();
      await ensurePlayerSetup();
      if (!isLatestQueueUpdateGeneration(generation)) {
        return false;
      }
      TrackPlayer.clear();
      resetQueueState();

      return true;
    }, "キューのリセット中にエラーが発生しました");
  }, [resetQueueState]);

  // 返却値をメモ化して不要な再計算を防止
  const returnValues = useMemo(
    () => ({
      shuffleQueue,
      unshuffleQueue,
      toggleShuffle,
      addToQueue,
      updateQueueWithContext,
      getCurrentContext,
      resetQueue,
      getQueueState,
      updateQueueState,
    }),
    [
      shuffleQueue,
      unshuffleQueue,
      toggleShuffle,
      addToQueue,
      updateQueueWithContext,
      getCurrentContext,
      resetQueue,
      getQueueState,
      updateQueueState,
    ],
  );

  return returnValues;
}
