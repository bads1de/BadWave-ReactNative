import { useEffect, useRef } from "react";
import { useActiveMediaItem } from "@rntp/player";
import Song from "@/types";
import useOnPlay from "@/hooks/audio/useOnPlay";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import type { QueueState } from "@/hooks/audio/TrackPlayer/types";

/**
 * アクティブトラックの変更を監視し、currentSong・キュー状態・再生回数を1箇所で同期するフック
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

  const isMounted = useRef(true);
  const initialActiveTrackIdRef = useRef<string | null>(
    activeTrack?.mediaId ?? null,
  );
  const lastProcessedTrackIdRef = useRef<string | null>(null);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isMounted.current || !activeTrack?.mediaId) return;
    if (lastProcessedTrackIdRef.current === activeTrack.mediaId) return;

    let song = songMap?.[activeTrack.mediaId];
    if (!song && activeTrack.extras?.originalSong) {
      song = activeTrack.extras.originalSong as Song;
    }
    if (!song) return;

    const shouldSkipPlayCount =
      lastProcessedTrackIdRef.current === null &&
      initialActiveTrackIdRef.current === activeTrack.mediaId;

    lastProcessedTrackIdRef.current = activeTrack.mediaId;
    setCurrentSong(song);
    applyQueueUpdate(() => ({
      lastProcessedTrackId: song.id,
      currentSongId: song.id,
    }));

    if (!shouldSkipPlayCount) {
      void onPlay(song.id);
    }
  }, [activeTrack, songMap, setCurrentSong, applyQueueUpdate, onPlay]);
}
