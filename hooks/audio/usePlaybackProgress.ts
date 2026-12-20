import { useCallback, useEffect, useRef, useState } from "react";
import TrackPlayer, { Event, type Progress } from "@rntp/player";
import {
  subscribeAppStateChange,
  useAppState,
} from "@/hooks/common/useAppState";

const ZERO_PROGRESS: Progress = {
  position: 0,
  duration: 0,
  buffered: 0,
  cached: 0,
};

type SeekListener = (positionSec: number) => void;
const seekListeners = new Set<SeekListener>();

/**
 * TrackPlayer.getProgress() を安全に読み取る。
 * 未初期化例外や不正な値を 0 にフォールバックする。
 */
export function readPlaybackProgress(): Progress {
  try {
    const progress = TrackPlayer.getProgress();
    if (!progress) return ZERO_PROGRESS;
    return {
      position:
        Number.isFinite(progress.position) && progress.position >= 0
          ? progress.position
          : 0,
      duration:
        Number.isFinite(progress.duration) && progress.duration > 0
          ? progress.duration
          : 0,
      buffered:
        Number.isFinite(progress.buffered) && progress.buffered >= 0
          ? progress.buffered
          : 0,
      cached:
        Number.isFinite(progress.cached) && progress.cached >= 0
          ? progress.cached
          : 0,
    };
  } catch {
    return ZERO_PROGRESS;
  }
}

/**
 * シーク直後の再生位置（秒）を全進捗購読者へ通知し、一時停止中でも即座に楽観更新する。
 */
export function notifyPlaybackSeek(positionSec: number): void {
  const safePos =
    Number.isFinite(positionSec) && positionSec >= 0 ? positionSec : 0;
  seekListeners.forEach((listener) => listener(safePos));
}

/**
 * シーク通知を購読する。
 */
export function subscribePlaybackSeek(listener: SeekListener): () => void {
  seekListeners.add(listener);
  return () => {
    seekListeners.delete(listener);
  };
}

function isSameProgress(a: Progress, b: Progress): boolean {
  return (
    a.position === b.position &&
    a.duration === b.duration &&
    a.buffered === b.buffered &&
    a.cached === b.cached
  );
}

interface UsePlaybackProgressOptions {
  /** ポーリング間隔（ミリ秒） */
  intervalMs: number;
  /** 有効フラグ（非フォーカス・非表示・オーバーレイ被覆時は false） */
  enabled?: boolean;
  /** 再生中フラグ（一時停止中はポーリングを完全停止する） */
  isPlaying: boolean;
}

export interface UsePlaybackProgressResult extends Progress {
  /** シーク操作直後などに表示位置を即時同期する（秒単位） */
  syncProgress: (optimisticPositionSec?: number) => void;
}

/**
 * 再生進捗を効率よく購読する共通フック。
 * - `enabled && isPlaying && appState === "active"` の時のみ setInterval でポーリングする。
 * - 一時停止中・バックグラウンド中はポーリングを完全停止し、UI メインスレッドの同期ブロックを排除する。
 * - 状態遷移・トラック切替・フォアグラウンド復帰・シーク直後のみ 1 回同期する。
 */
export function usePlaybackProgress({
  intervalMs,
  enabled = true,
  isPlaying,
}: UsePlaybackProgressOptions): UsePlaybackProgressResult {
  const appState = useAppState();
  const didMountRef = useRef(false);
  const [progress, setProgress] = useState<Progress>(() =>
    enabled ? readPlaybackProgress() : ZERO_PROGRESS,
  );

  const syncFromNative = useCallback(() => {
    const next = readPlaybackProgress();
    setProgress((prev) => (isSameProgress(prev, next) ? prev : next));
  }, []);

  const syncProgress = useCallback(
    (optimisticPositionSec?: number) => {
      if (typeof optimisticPositionSec === "number") {
        const safePos =
          Number.isFinite(optimisticPositionSec) && optimisticPositionSec >= 0
            ? optimisticPositionSec
            : 0;
        setProgress((prev) => {
          const clampedPos =
            prev.duration > 0 ? Math.min(safePos, prev.duration) : safePos;
          if (prev.position === clampedPos) return prev;
          return { ...prev, position: clampedPos };
        });
        return;
      }
      syncFromNative();
    },
    [syncFromNative],
  );

  // enabled が false → true に再遷移した時、初回マウント以外で 1 回だけ非同期同期する
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (!enabled) return;

    const timer = setTimeout(syncFromNative, 0);
    return () => clearTimeout(timer);
  }, [enabled, syncFromNative]);

  // イベント駆動の 1 回同期（フォアグラウンド復帰・シーク・TrackPlayer 状態変化）
  useEffect(() => {
    if (!enabled) return;

    const subscriptions: { remove: () => void }[] = [];

    const unsubAppState = subscribeAppStateChange((nextState) => {
      if (nextState === "active") {
        syncFromNative();
      }
    });

    const unsubSeek = subscribePlaybackSeek((positionSec) => {
      syncProgress(positionSec);
    });

    if (typeof TrackPlayer.addEventListener === "function") {
      const eventNames = [
        Event?.IsPlayingChanged,
        Event?.PlaybackStateChanged,
        Event?.MediaItemTransition,
      ];
      for (const eventName of eventNames) {
        if (eventName) {
          const sub = TrackPlayer.addEventListener(eventName, () => {
            syncFromNative();
          });
          if (sub && typeof sub.remove === "function") {
            subscriptions.push(sub);
          }
        }
      }
    }

    return () => {
      unsubAppState();
      unsubSeek();
      subscriptions.forEach((sub) => sub.remove());
    };
  }, [enabled, syncFromNative, syncProgress]);

  // 再生中かつアクティブかつ有効時のみポーリングを起動する
  const shouldPoll = enabled && isPlaying && appState === "active";

  useEffect(() => {
    if (!shouldPoll) return;

    const id = setInterval(syncFromNative, intervalMs);
    return () => clearInterval(id);
  }, [shouldPoll, intervalMs, syncFromNative]);

  return {
    position: progress.position,
    duration: progress.duration,
    buffered: progress.buffered,
    cached: progress.cached,
    syncProgress,
  };
}
