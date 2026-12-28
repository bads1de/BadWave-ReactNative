import { useEffect, useRef, useState } from "react";
import TrackPlayer, {
  Event,
  useActiveMediaItem,
  useIsPlaying,
} from "@rntp/player";
import Song from "@/types";
import getLocalSongById from "@/actions/song/getLocalSongById";
import useOnPlay from "@/hooks/audio/useOnPlay";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import type { QueueState } from "@/hooks/audio/TrackPlayer/types";

export const PLAY_COUNT_DEBOUNCE_MS = 3000;

function normalizeActiveIndex(index: unknown): number | null {
  return typeof index === "number" && Number.isInteger(index) && index >= 0
    ? index
    : null;
}

/**
 * アクティブトラックの変更を監視し、currentSong・キュー状態・再生回数を1箇所で同期するフック
 * 再生回数は連続スキップによる通信嵐を防ぐため、3秒継続再生後にカウントする。
 *
 * Song オブジェクトの解決順序:
 * 1. 引数の songMap（画面コンテキストの曲一覧）
 * 2. useQueueStore の songMap（キュー構築時に JS 側で保持したマップ）
 * 3. SQLite 単曲取得（アプリ再起動後のネイティブ再生キュー復元時フォールバック）
 */
export function useActiveTrackSync(
  songMap?: Record<string, Song>,
  updateQueueState?: (
    updater: (state: QueueState) => Partial<QueueState>,
  ) => void,
) {
  const activeTrack = useActiveMediaItem();
  const isPlaying = useIsPlaying();
  const setCurrentSong = useAudioStore((state) => state.setCurrentSong);
  const storeSetQueueState = useQueueStore((state) => state.setQueueState);
  const queueSongMap = useQueueStore((state) => state.songMap);
  const queueLength = useQueueStore((state) => state.queue.length);
  const onPlay = useOnPlay();

  const applyQueueUpdate = updateQueueState ?? storeSetQueueState;

  const activeMediaId = activeTrack?.mediaId ?? null;
  const syncResolvedSong = activeMediaId
    ? (songMap?.[activeMediaId] ?? queueSongMap?.[activeMediaId])
    : undefined;

  const [fallbackSong, setFallbackSong] = useState<Song | null>(null);

  // MediaItemTransition の index を JS 側ストアに反映（レンダー中の同期 getter 呼び出しを排除）
  useEffect(() => {
    const subscription = TrackPlayer.addEventListener(
      Event.MediaItemTransition,
      (event) => {
        applyQueueUpdate(() => ({
          activeIndex: normalizeActiveIndex(event?.index),
        }));
      },
    );
    return () => {
      subscription.remove();
    };
  }, [applyQueueUpdate]);

  // JS リロード/Fast Refresh 後など、ネイティブキューが残っていて JS ストアだけ空のとき復元する
  const queueHydratedRef = useRef(false);
  useEffect(() => {
    if (!activeMediaId || queueLength > 0 || queueHydratedRef.current) {
      return;
    }
    queueHydratedRef.current = true;

    let nativeQueue: ReturnType<typeof TrackPlayer.getQueue> = [];
    try {
      if (typeof TrackPlayer.getQueue === "function") {
        nativeQueue = TrackPlayer.getQueue();
      }
    } catch {
      nativeQueue = [];
    }
    if (nativeQueue.length === 0) {
      return;
    }

    applyQueueUpdate((state) => ({
      queue: nativeQueue,
      originalQueue:
        state.isShuffleEnabled && state.originalQueue.length > 0
          ? state.originalQueue
          : nativeQueue,
    }));
  }, [activeMediaId, queueLength, applyQueueUpdate]);

  // JS 側マップ未ヒット時（アプリ再起動後のネイティブ復元など）のみ SQLite から単曲補完する
  useEffect(() => {
    if (!activeMediaId || syncResolvedSong) {
      return;
    }

    let cancelled = false;
    void getLocalSongById(activeMediaId)
      .then((song) => {
        if (!cancelled && song) {
          setFallbackSong(song);
        }
      })
      .catch((error) => {
        console.error(
          "[useActiveTrackSync] Failed to load fallback song from SQLite:",
          error,
        );
      });

    return () => {
      cancelled = true;
    };
  }, [activeMediaId, syncResolvedSong]);

  const resolvedSong =
    syncResolvedSong ??
    (fallbackSong && fallbackSong.id === activeMediaId
      ? fallbackSong
      : undefined);
  const resolvedSongId = resolvedSong?.id ?? null;

  const initialActiveTrackIdRef = useRef<string | null>(activeMediaId);
  const lastProcessedTrackIdRef = useRef<string | null>(null);
  const lastCountedTrackIdRef = useRef<string | null>(null);

  // Effect #1: トラック変更時に UI とキュー状態を即座に同期する
  useEffect(() => {
    if (!activeMediaId) {
      lastProcessedTrackIdRef.current = null;
      lastCountedTrackIdRef.current = null;
      initialActiveTrackIdRef.current = null;
      applyQueueUpdate(() => ({ activeIndex: null }));
      return;
    }
    if (!resolvedSong) return;
    if (lastProcessedTrackIdRef.current === activeMediaId) return;

    const isInitialTrack =
      lastProcessedTrackIdRef.current === null &&
      initialActiveTrackIdRef.current === activeMediaId;

    lastProcessedTrackIdRef.current = activeMediaId;
    lastCountedTrackIdRef.current = isInitialTrack ? activeMediaId : null;

    let activeIndex: number | null = null;
    try {
      activeIndex = normalizeActiveIndex(TrackPlayer.getActiveMediaItemIndex());
    } catch {
      activeIndex = null;
    }

    setCurrentSong(resolvedSong);
    applyQueueUpdate(() => ({
      lastProcessedTrackId: resolvedSong.id,
      currentSongId: resolvedSong.id,
      activeIndex,
    }));
  }, [activeMediaId, resolvedSong, setCurrentSong, applyQueueUpdate]);

  // Effect #2: 再生中で3秒以上継続再生されたトラックのみ再生回数・履歴を記録する
  useEffect(() => {
    if (!activeMediaId || !resolvedSongId || !isPlaying) return;
    if (lastCountedTrackIdRef.current === activeMediaId) return;

    const timerId = setTimeout(() => {
      if (lastCountedTrackIdRef.current === activeMediaId) return;
      lastCountedTrackIdRef.current = activeMediaId;
      void onPlay(resolvedSongId);
    }, PLAY_COUNT_DEBOUNCE_MS);

    return () => {
      clearTimeout(timerId);
    };
  }, [activeMediaId, resolvedSongId, isPlaying, onPlay]);
}
