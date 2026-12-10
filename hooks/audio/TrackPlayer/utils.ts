// hooks/TrackPlayer/utils.ts
import type { MediaItem } from "@rntp/player";
import Song from "@/types";
import { OfflineStorageService } from "@/services/OfflineStorageService";
import type { SongPathInfo } from "@/actions/download/getSongPathsBatch";
import * as FileSystem from "expo-file-system/legacy";
import { getErrorMessage } from "@/lib/utils/error";

const TRACK_CONVERSION_CONCURRENCY = 20;

// グローバルインスタンス
let offlineStorageService: OfflineStorageService;

/**
 * OfflineStorageServiceのインスタンスを取得
 * テストではモックされる
 */
export function getOfflineStorageService(): OfflineStorageService {
  if (!offlineStorageService) {
    offlineStorageService = new OfflineStorageService();
  }
  return offlineStorageService;
}

/**
 * 曲データをTrackPlayerのメディアアイテム形式に変換
 * ローカルにダウンロードされている場合はローカルパスを使用
 *
 * @param song 変換する曲
 * @param prefetchedPaths convertToTracks から渡される事前取得済みパス情報。
 *   指定された場合は個別のDBクエリ(getSongLocalPath)を行わない（N+1回避）。
 */
export async function convertSongToTrack(
  song: Song,
  prefetchedPaths?: SongPathInfo,
): Promise<MediaItem> {
  try {
    const storage = getOfflineStorageService();

    // 事前取得済みならそれを使い、無ければ従来どおり個別クエリを行う
    let localPath =
      prefetchedPaths !== undefined
        ? prefetchedPaths.localPath
        : await storage.getSongLocalPath(song.id);

    // フォールバック先のリモートURL。
    // DBの original_song_path を優先し、無ければ Song.song_path を使う。
    const remoteUrl = prefetchedPaths?.originalPath || song.song_path;

    if (localPath) {
      // 再生直前に実ファイルが存在するか最終チェック
      const fileInfo = await FileSystem.getInfoAsync(localPath);
      if (!fileInfo.exists) {
        // OS都合等でファイルが消えた（DBに齟齬がある）場合、自己修復してリモートへフォールバック
        console.warn(
          `[TrackPlayer] Missing local file for ${song.title}. Falling back to streaming.`,
        );
        localPath = null;
        // DBから記録を消去し、アイコンなども未ダウンロード状態に戻るようにする
        await storage.deleteSong(song.id);
      }
    }

    let localImagePath =
      prefetchedPaths?.localImagePath ?? song.local_image_path ?? null;
    if (localImagePath) {
      const imgInfo = await FileSystem.getInfoAsync(localImagePath);
      if (!imgInfo.exists) {
        localImagePath = null;
      }
    }

    const artworkUrl =
      localImagePath ||
      prefetchedPaths?.originalImagePath ||
      song.image_path ||
      "";

    const track: MediaItem = {
      mediaId: String(song.id || ""),
      url: localPath || remoteUrl || "", // ローカルパスがあればそれを使用、なければリモートURL
      title: song.title || "",
      artist: song.author || "",
      artworkUrl,
      extras: { originalSong: song }, // 元のSongオブジェクトを保持
    };
    return track;
  } catch (error) {
    console.error(`Error converting song to track: ${error}`);
    // エラー時はリモートURLを使用
    return {
      mediaId: String(song.id || ""),
      url: song.song_path || "",
      title: song.title || "",
      artist: song.author || "",
      artworkUrl: song.image_path || "",
      extras: { originalSong: song }, // 元のSongオブジェクトを保持
    };
  }
}

/**
 * 複数の曲をトラック形式に変換
 *
 * 曲ごとに getSongLocalPath を呼ぶとN+1クエリになるため、
 * 先に getSongPathsBatch でパス情報を一括取得してから変換する。
 */
export async function convertToTracks(songs: Song[]): Promise<MediaItem[]> {
  if (!songs || songs.length === 0) {
    return [];
  }

  const storage = getOfflineStorageService();

  // 全曲のパス情報を1回のクエリでまとめて取得（N+1回避）
  const pathMap = await storage.getSongPathsBatch(
    songs.map((song) => song.id),
  );

  // チャンク分割して並行 FileSystem アクセス数を制限する
  const tracks: MediaItem[] = [];
  for (let i = 0; i < songs.length; i += TRACK_CONVERSION_CONCURRENCY) {
    const chunk = songs.slice(i, i + TRACK_CONVERSION_CONCURRENCY);
    const converted = await Promise.all(
      chunk.map((song) => convertSongToTrack(song, pathMap.get(song.id))),
    );
    tracks.push(...converted);
  }
  return tracks;
}

/**
 * エラーをログに記録する単純なユーティリティ
 */
export function logError(error: unknown, context: string): void {
  console.error(`${context}:`, error);

  if (error && typeof error === "object" && "message" in error) {
    console.error("エラー詳細:", getErrorMessage(error));
  } else if (error instanceof Error) {
    console.error("エラー:", getErrorMessage(error));
  }
}

/**
 * 非同期操作を安全に実行するヘルパー関数
 * @param operation 実行する非同期操作
 * @param errorContext エラー時のコンテキスト情報
 * @returns 操作の結果またはundefined（エラー時）
 */
export async function safeAsyncOperation<T>(
  operation: () => Promise<T>,
  errorContext: string,
  onError?: (error: unknown) => void,
): Promise<T | undefined> {
  try {
    return await operation();
  } catch (error) {
    logError(error, errorContext);

    if (onError) {
      onError(error);
    }

    return undefined;
  }
}
/**
 * Fisher-Yatesアルゴリズムを使用して配列をシャッフルする
 * 元の配列は変更せず、新しい配列を返す
 */
export function shuffleArray<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
