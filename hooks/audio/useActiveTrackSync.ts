import { useEffect, useRef } from "react";
import { useActiveMediaItem } from "@rntp/player";
import Song from "@/types";
import useOnPlay from "@/hooks/audio/useOnPlay";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import type { QueueState } from "@/hooks/audio/TrackPlayer/types";

export const PLAY_COUNT_DEBOUNCE_MS = 3000;

/**
 * アクティブトラックの変更を監視し、currentSong・キュー状態・再生回数を1箇所で同期するフック
 * 再生回数は連続スキップによる通信嵐を防ぐため、3秒継続再生後にカウントする。
 */
export function useActiveTrackSync(
  songMap?: Record<string, Song>,
  updateQueueState?: (
    updater: (state: QueueState) => Partial<QueueState>,
  ) => void,
) {
  const activeTrack = useActiveMediaItem();
  const setCurrentSong = useAudioStore((state) => state.setCurrentSong);
  const storeSetQueueState = useQueueStore((state) => state.setQueueState);
  const onPlay = useOnPlay();

  const applyQueueUpdate = updateQueueState ?? storeSetQueueState;

  const activeMediaId = activeTrack?.mediaId ?? null;
  let resolvedSong: Song | undefined;
  if (activeMediaId) {
    resolvedSong = songMap?.[activeMediaId];
    if (!resolvedSong && activeTrack?.extras?.originalSong) {
      resolvedSong = activeTrack.extras.originalSong as Song;
    }
  }
  const resolvedSongId = resolvedSong?.id ?? null;

  const initialActiveTrackIdRef = useRef<string | null>(activeMediaId);
  const lastProcessedTrackIdRef = useRef<string | null>(null);
  const lastCountedTrackIdRef = useRef<string | null>(null);

  // Effect #1: トラック変更時に UI とキュー状態を即座に同期する
  useEffect(() => {
    if (!activeMediaId || !resolvedSong) return;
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

  // Effect #2: 3秒以上継続再生されたトラックのみ再生回数・履歴を記録する
  useEffect(() => {
    if (!activeMediaId || !resolvedSongId) return;
    if (lastCountedTrackIdRef.current === activeMediaId) return;

    const timerId = setTimeout(() => {
      if (lastCountedTrackIdRef.current === activeMediaId) return;
      lastCountedTrackIdRef.current = activeMediaId;
      void onPlay(resolvedSongId);
    }, PLAY_COUNT_DEBOUNCE_MS);

    return () => {
      clearTimeout(timerId);
    };
  }, [activeMediaId, resolvedSongId, onPlay]);
}
