// hooks/TrackPlayer/types.ts
import type { MediaItem } from "@rntp/player";
import type Song from "@/types";

/**
 * 再生コンテキストタイプ
 */
export type PlayContextType =
  | "home"
  | "playlist"
  | "liked"
  | "search"
  | "genre"
  | "topPlayedSongs"
  | "forYou"
  | null;

/**
 * 再生コンテキスト情報
 */
export interface PlayContext {
  type: PlayContextType;
  id?: string;
  sectionId?: string;
}

/**
 * キューの状態
 */
export interface QueueState {
  isShuffleEnabled: boolean;
  originalQueue: MediaItem[];
  /** 現在の再生キュー順序（NextSong 等が同期 TrackPlayer.getQueue() を呼ばずに参照する） */
  queue: MediaItem[];
  /** ネイティブ MediaItem.extras 肥大化を防ぐための JS 側 Song マップ */
  songMap: Record<string, Song>;
  lastProcessedTrackId: string | null;
  currentSongId: string | null;
  /** 現在の再生位置。ネイティブの同期 getter をレンダー中に呼ばないため JS 側で保持する */
  activeIndex: number | null;
  context: PlayContext;
}

/**
 * キュー操作の結果型
 */
export interface QueueOperationResult {
  success: boolean;
  errorMessage?: string;
}

