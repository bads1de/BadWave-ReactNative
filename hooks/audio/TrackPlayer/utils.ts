// hooks/TrackPlayer/utils.ts
import type { MediaItem } from "@rntp/player";
import Song from "@/types";
import { OfflineStorageService } from "@/services/OfflineStorageService";
import type { SongPathInfo } from "@/actions/download/getSongPathsBatch";
import clearLocalPaths from "@/actions/download/clearLocalPaths";
import * as FileSystem from "expo-file-system/legacy";
import { getErrorMessage } from "@/lib/utils/error";

const TRACK_CONVERSION_CONCURRENCY = 20;

interface ExistingDownloadFiles {
  downloadDir: string;
  imagesDir: string;
  audioNames: Set<string> | null;
  imageNames: Set<string> | null;
}

function normalizeFileName(name: string): string {
  try {
    return decodeURIComponent(name).normalize("NFC");
  } catch {
    return name.normalize("NFC");
  }
}

/**
 * ディレクトリ一覧 Set を使って直接の子ファイルの存在を O(1) 判定する。
 * ディレクトリ読取失敗（names === null）やサブディレクトリ配下の場合は null を返し、
 * 呼び出し元で FileSystem.getInfoAsync へフォールバックする。
 */
function checkDirectChildExists(
  fullPath: string,
  dirPrefix: string,
  normalizedNames: Set<string> | null,
): boolean | null {
  if (!normalizedNames || !fullPath.startsWith(dirPrefix)) {
    return null;
  }
  const relative = fullPath.slice(dirPrefix.length);
  if (!relative || relative.includes("/")) {
    return null;
  }
  return normalizedNames.has(normalizeFileName(relative));
}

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
 * downloads/ および downloads/images/ の既存ファイル一覧を
 * readDirectoryAsync 最大 2 回で Set 化する（2N 回の getInfoAsync を O(1) 照合へ置換）
 */
async function loadExistingDownloadFiles(
  needAudioDir: boolean,
  needImagesDir: boolean,
): Promise<ExistingDownloadFiles | undefined> {
  if (
    !FileSystem.documentDirectory ||
    typeof FileSystem.readDirectoryAsync !== "function"
  ) {
    return undefined;
  }

  const downloadDir = `${FileSystem.documentDirectory}downloads/`;
  const imagesDir = `${FileSystem.documentDirectory}downloads/images/`;

  const [audioEntries, imageEntries] = await Promise.all([
    needAudioDir
      ? FileSystem.readDirectoryAsync(downloadDir).catch(() => null)
      : Promise.resolve(null),
    needImagesDir
      ? FileSystem.readDirectoryAsync(imagesDir).catch(() => null)
      : Promise.resolve(null),
  ]);

  const audioNames = audioEntries
    ? new Set(audioEntries.map(normalizeFileName))
    : null;
  const imageNames = imageEntries
    ? new Set(imageEntries.map(normalizeFileName))
    : null;

  return { downloadDir, imagesDir, audioNames, imageNames };
}

/**
 * 曲データをTrackPlayerのメディアアイテム形式に変換
 * ローカルにダウンロードされている場合はローカルパスを使用
 *
 * @param song 変換する曲
 * @param prefetchedPaths convertToTracks から渡される事前取得済みパス情報。
 *   指定された場合は個別のDBクエリ(getSongLocalPath)を行わない（N+1回避）。
 * @param existingFiles convertToTracks から渡されるディレクトリ単位の既存ファイル Set。
 *   指定された場合は O(1) 照合を行い、曲ごとの FileSystem.getInfoAsync を回避する。
 * @param missingSongIds 欠損が検出された曲 ID の収集先（渡された場合は呼び出し元で非同期一括修復する）。
 */
export async function convertSongToTrack(
  song: Song,
  prefetchedPaths?: SongPathInfo,
  existingFiles?: ExistingDownloadFiles,
  missingSongIds?: string[],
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
      const fastExists = existingFiles
        ? checkDirectChildExists(
            localPath,
            existingFiles.downloadDir,
            existingFiles.audioNames,
          )
        : null;
      let exists: boolean;
      if (fastExists !== null) {
        exists = fastExists;
      } else {
        const fileInfo = await FileSystem.getInfoAsync(localPath);
        exists = fileInfo.exists;
      }

      if (!exists) {
        // OS都合等でファイルが消えた（DBに齟齬がある）場合、自己修復してリモートへフォールバック
        console.warn(
          `[TrackPlayer] Missing local file for ${song.title}. Falling back to streaming.`,
        );
        localPath = null;
        if (missingSongIds) {
          if (song.id) {
            missingSongIds.push(song.id);
          }
        } else {
          // 単曲変換時は非同期で自己修復
          void clearLocalPaths(song.id ? [song.id] : []).catch((err) => {
            console.error("[TrackPlayer] Failed to clear missing local path:", err);
          });
        }
      }
    }

    let localImagePath =
      prefetchedPaths?.localImagePath ?? song.local_image_path ?? null;
    if (localImagePath) {
      const fastImgExists = existingFiles
        ? checkDirectChildExists(
            localImagePath,
            existingFiles.imagesDir,
            existingFiles.imageNames,
          )
        : null;
      let imgExists: boolean;
      if (fastImgExists !== null) {
        imgExists = fastImgExists;
      } else {
        const imgInfo = await FileSystem.getInfoAsync(localImagePath);
        imgExists = imgInfo.exists;
      }
      if (!imgExists) {
        localImagePath = null;
      }
    }

    const artworkUrl =
      localImagePath ||
      prefetchedPaths?.originalImagePath ||
      song.image_path ||
      "";

    // Android Binder IPC の 1MB 制限（TransactionTooLargeException）回避のため
    // extras.originalSong は付与しない（JS 側 useQueueStore.songMap で保持する）
    const track: MediaItem = {
      mediaId: String(song.id || ""),
      url: localPath || remoteUrl || "", // ローカルパスがあればそれを使用、なければリモートURL
      title: song.title || "",
      artist: song.author || "",
      artworkUrl,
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
    };
  }
}

/**
 * 複数の曲をトラック形式に変換
 *
 * 1. getSongPathsBatch でパス情報を一括取得（SQLite N+1 回避）
 * 2. readDirectoryAsync 最大 2 回で既存ファイル Set を構築（FileSystem 2N 回 I/O 回避）
 * 3. 欠損ファイルがあれば再生開始をブロックせず clearLocalPaths で非同期一括修復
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

  // ローカルパスが 1 件でもある場合のみディレクトリ一覧を最大 2 回取得する
  let needAudioDir = false;
  let needImagesDir = false;
  for (const song of songs) {
    const info = pathMap.get(song.id);
    if (info?.localPath) {
      needAudioDir = true;
    }
    if (info?.localImagePath ?? song.local_image_path) {
      needImagesDir = true;
    }
    if (needAudioDir && needImagesDir) {
      break;
    }
  }

  const existingFiles =
    needAudioDir || needImagesDir
      ? await loadExistingDownloadFiles(needAudioDir, needImagesDir)
      : undefined;

  const missingSongIds: string[] = [];

  // チャンク分割して並行実行数を制限（通常パスは Set O(1) 照合で即時完了）
  const tracks: MediaItem[] = [];
  for (let i = 0; i < songs.length; i += TRACK_CONVERSION_CONCURRENCY) {
    const chunk = songs.slice(i, i + TRACK_CONVERSION_CONCURRENCY);
    const converted = await Promise.all(
      chunk.map((song) =>
        convertSongToTrack(
          song,
          pathMap.get(song.id),
          existingFiles,
          missingSongIds,
        ),
      ),
    );
    tracks.push(...converted);
  }

  // 欠損ファイルの DB 記録は再生開始をブロックせず非同期で一括修復する
  if (missingSongIds.length > 0) {
    void clearLocalPaths(missingSongIds).catch((err) => {
      console.error("[TrackPlayer] Failed to clear missing local paths:", err);
    });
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
