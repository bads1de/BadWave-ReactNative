import { useEffect, useRef, useState } from "react";
import { useActiveMediaItem, useIsPlaying } from "@rntp/player";
import Song from "@/types";
import getLocalSongById from "@/actions/song/getLocalSongById";
import useOnPlay from "@/hooks/audio/useOnPlay";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import type { QueueState } from "@/hooks/audio/TrackPlayer/types";

export const PLAY_COUNT_DEBOUNCE_MS = 3000;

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
  const onPlay = useOnPlay();

  const applyQueueUpdate = updateQueueState ?? storeSetQueueState;

  const activeMediaId = activeTrack?.mediaId ?? null;
  const syncResolvedSong = activeMediaId
    ? (songMap?.[activeMediaId] ?? queueSongMap?.[activeMediaId])
    : undefined;

  const [fallbackSong, setFallbackSong] = useState<Song | null>(null);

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
      return;
    }
    if (!resolvedSong) return;
    if (lastProcessedTrackIdRef.current === activeMediaId) return;

    const isInitialTrack =
      lastProcessedTrackIdRef.current === null &&
      initialActiveTrackIdRef.current === activeMediaId;

    lastProcessedTrackIdRef.current = activeMediaId;
    lastCountedTrackIdRef.current = isInitialTrack ? activeMediaId : null;

    setCurrentSong(resolvedSong);
    applyQueueUpdate(() => ({
      lastProcessedTrackId: resolvedSong.id,
      currentSongId: resolvedSong.id,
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
