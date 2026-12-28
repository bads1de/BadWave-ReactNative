import * as FileSystem from "expo-file-system/legacy";
import Song from "@/types";
import { getErrorMessage } from "@/lib/utils/error";
import getLocalPaths from "@/actions/download/getLocalPaths";
import getSongPathsBatch from "@/actions/download/getSongPathsBatch";
import type { SongPathInfo } from "@/actions/download/getSongPathsBatch";
import getDownloadedSongsFromDb from "@/actions/download/getDownloadedSongs";
import getDownloadedFiles from "@/actions/download/getDownloadedFiles";
import setLocalPaths from "@/actions/download/setLocalPaths";
import clearLocalPaths from "@/actions/download/clearLocalPaths";

/**
 * ファイル操作を一度に実行する件数。
 * ダウンロード済み曲が多い環境で、ネイティブの FileSystem 呼び出しを
 * 無制限に並列実行しないための上限。
 */
const FILE_IO_CONCURRENCY = 20;

export interface DownloadResult {
  success: boolean;
  cancelled?: boolean;
  error?: string;
}

export interface DownloadSongOptions {
  signal?: AbortSignal;
}

export interface BatchDeleteOptions {
  signal?: AbortSignal;
  onProgress?: (current: number, total: number) => void;
}

export interface BatchDeleteResult {
  success: boolean;
  cancelled?: boolean;
  deletedCount: number;
  failedCount: number;
  error?: string;
}

function sanitizeSongId(songId: string): string {
  return songId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function isValidExistingFile(
  info: FileSystem.FileInfo,
): info is FileSystem.FileInfo & { exists: true } {
  if (!info.exists) {
    return false;
  }
  if ("size" in info && typeof info.size === "number" && info.size <= 0) {
    return false;
  }
  return true;
}

async function runInChunks<T, R>(
  items: T[],
  task: (item: T) => Promise<R>,
  concurrency = FILE_IO_CONCURRENCY,
): Promise<R[]> {
  const results: R[] = [];

  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    results.push(...(await Promise.all(chunk.map(task))));
  }

  return results;
}

/**
 * オフライン再生のためのストレージサービス
 * ファイルのダウンロード・削除・容量チェック・孤立ファイル GC を担当する。
 *
 * DB (SQLite) への読み書きは actions/download/ に委譲し、
 * このサービスは FileSystem 操作とその組み立てに専念する。
 */
interface InFlightDownloadEntry {
  promise: Promise<DownloadResult>;
  controller: AbortController;
  activeCallers: number;
  cancelling: boolean;
}

export class OfflineStorageService {
  private readonly DOWNLOAD_DIR = FileSystem.documentDirectory + "downloads/";
  private readonly IMAGES_DIR =
    FileSystem.documentDirectory + "downloads/images/";
  private readonly MINIMUM_FREE_SPACE = 50 * 1024 * 1024; // 50MB
  private readonly inFlightDownloads = new Map<
    string,
    InFlightDownloadEntry
  >();
  private dirInitializedPromise: Promise<void> | null = null;
  private cleanupPromise: Promise<{ deletedCount: number }> | null = null;
  private cleanupRequested = false;
  private clearAllPromise: Promise<{ success: boolean; error?: string }> | null =
    null;
  private pendingDeletes = new Map<string, Set<Promise<unknown>>>();

  /** 削除処理中は同じ曲の新規ダウンロードを待機させ、ファイルと DB パスの競合を防ぐ */
  private async trackPendingDeletes<T>(
    songIds: string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    const pending = operation();
    for (const songId of songIds) {
      let entries = this.pendingDeletes.get(songId);
      if (!entries) {
        entries = new Set();
        this.pendingDeletes.set(songId, entries);
      }
      entries.add(pending);
    }
    try {
      return await pending;
    } finally {
      for (const songId of songIds) {
        const entries = this.pendingDeletes.get(songId);
        if (!entries) continue;
        entries.delete(pending);
        if (entries.size === 0) {
          this.pendingDeletes.delete(songId);
        }
      }
    }
  }

  /**
   * ダウンロードディレクトリが存在することを確認（初回成功後はメモ化）
   */
  private async ensureDownloadDirectory(): Promise<void> {
    if (this.dirInitializedPromise) {
      return this.dirInitializedPromise;
    }

    const initPromise = (async () => {
      try {
        const dirInfo = await FileSystem.getInfoAsync(this.DOWNLOAD_DIR);

        if (!dirInfo.exists) {
          await FileSystem.makeDirectoryAsync(this.DOWNLOAD_DIR, {
            intermediates: true,
          });
        }

        // 画像ディレクトリも確認
        const imagesDirInfo = await FileSystem.getInfoAsync(this.IMAGES_DIR);

        if (!imagesDirInfo.exists) {
          await FileSystem.makeDirectoryAsync(this.IMAGES_DIR, {
            intermediates: true,
          });
        }
      } catch (error) {
        console.error("Failed to create download directory:", error);
        throw error;
      }
    })();

    this.dirInitializedPromise = initPromise;
    void initPromise.catch(() => {
      if (this.dirInitializedPromise === initPromise) {
        this.dirInitializedPromise = null;
      }
    });
    return initPromise;
  }

  /**
   * `.tmp` へダウンロード → サイズ検証 → `moveAsync` でアトミック確定する共通ヘルパー。
   * `signal` の abort 時は `DownloadResumable.cancelAsync()` で通信を実中断し `.tmp` を削除する。
   */
  private async downloadFileAtomically(
    url: string,
    finalPath: string,
    signal?: AbortSignal,
  ): Promise<DownloadResult> {
    if (signal?.aborted) {
      return {
        success: false,
        cancelled: true,
        error: "Download cancelled",
      };
    }

    const tmpPath = `${finalPath}.tmp`;
    const downloadResumable = FileSystem.createDownloadResumable(url, tmpPath);

    const onAbort = () => {
      void downloadResumable.cancelAsync().catch(() => {});
    };

    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      const downloadResult = await downloadResumable.downloadAsync();

      if (signal?.aborted || !downloadResult) {
        await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(
          () => {},
        );
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }

      if (downloadResult.status !== 200) {
        await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(
          () => {},
        );
        return {
          success: false,
          error: `Download failed with status code: ${downloadResult.status}`,
        };
      }

      // ダウンロード完了後のサイズ検証（0 バイト破損ファイルの確定を防止）
      const tmpInfo = await FileSystem.getInfoAsync(tmpPath);
      if (!isValidExistingFile(tmpInfo)) {
        await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(
          () => {},
        );
        return {
          success: false,
          error: "Downloaded file is empty or missing.",
        };
      }

      if (signal?.aborted) {
        await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(
          () => {},
        );
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }

      // アトミックに最終パスへ確定
      await FileSystem.moveAsync({ from: tmpPath, to: finalPath });
      return { success: true };
    } catch (downloadError) {
      await FileSystem.deleteAsync(tmpPath, { idempotent: true }).catch(
        () => {},
      );
      if (signal?.aborted) {
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }
      throw downloadError;
    } finally {
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
      // expo-file-system/legacy の DownloadResumable は完了・失敗時に進捗リスナーを解除しないため明示解放する
      const cleanupTarget = downloadResumable as unknown as {
        removeSubscription?: () => void;
      };
      cleanupTarget.removeSubscription?.();
    }
  }

  /**
   * 画像を `.tmp` 経由でアトミックにダウンロードし、ローカルパスを返す
   * @param imageUrl 画像のURL
   * @param songId 曲のID
   * @param signal キャンセル用 AbortSignal
   * @returns ローカルパス（失敗・キャンセル時はnull）
   */
  private async downloadImage(
    imageUrl: string,
    songId: string,
    signal?: AbortSignal,
  ): Promise<{ path: string | null; newlyCreated: boolean }> {
    try {
      // 画像URLが空またはキャンセル済みの場合はスキップ
      if (!imageUrl || signal?.aborted) {
        return { path: null, newlyCreated: false };
      }

      // 保存先のローカルパスを作成（曲音声と同じくIDをサニタイズ）
      const sanitizedId = sanitizeSongId(songId);
      const localPath = `${this.IMAGES_DIR}${sanitizedId}_artwork.jpg`;

      // 既に有効なファイルがダウンロード済みかチェック
      const fileInfo = await FileSystem.getInfoAsync(localPath);

      if (isValidExistingFile(fileInfo)) {
        console.log(`Image already downloaded: ${songId}`);
        return { path: localPath, newlyCreated: false };
      }

      if (fileInfo.exists) {
        await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(
          () => {},
        );
      }

      const result = await this.downloadFileAtomically(
        imageUrl,
        localPath,
        signal,
      );

      if (result.success) {
        console.log(`Image downloaded successfully: ${songId}`);
        return { path: localPath, newlyCreated: true };
      }

      if (!result.cancelled) {
        console.error(result.error ?? `Image download failed: ${songId}`);
      }
      return { path: null, newlyCreated: false };
    } catch (error) {
      console.error("Error downloading image:", error);
      return { path: null, newlyCreated: false };
    }
  }

  /**
   * 曲をダウンロードし、ローカルDBにパスを保存（同一IDの同時ダウンロードを重複排除）
   * @param song ダウンロードする曲
   * @param options キャンセル用 AbortSignal 等
   * @returns ダウンロード結果
   */
  private attachCallerToEntry(
    entry: InFlightDownloadEntry,
    signal?: AbortSignal,
  ): Promise<DownloadResult> {
    entry.activeCallers += 1;

    if (!signal) {
      return entry.promise;
    }

    return new Promise<DownloadResult>((resolve) => {
      let settled = false;

      const finish = (result: DownloadResult) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onCallerAbort);
        resolve(result);
      };

      const onCallerAbort = () => {
        entry.activeCallers = Math.max(0, entry.activeCallers - 1);
        if (entry.activeCallers === 0) {
          entry.cancelling = true;
          entry.controller.abort();
        }
        finish({
          success: false,
          cancelled: true,
          error: "Download cancelled",
        });
      };

      if (signal.aborted) {
        onCallerAbort();
        return;
      }

      signal.addEventListener("abort", onCallerAbort, { once: true });
      void entry.promise.then(finish);
    });
  }

  async downloadSong(
    song: Song,
    options?: DownloadSongOptions,
  ): Promise<DownloadResult> {
    const signal = options?.signal;
    if (signal?.aborted) {
      return {
        success: false,
        cancelled: true,
        error: "Download cancelled",
      };
    }

    while (true) {
      const blockingOperation = this.cleanupPromise ?? this.clearAllPromise;
      if (blockingOperation) {
        await blockingOperation;
        if (signal?.aborted) {
          return {
            success: false,
            cancelled: true,
            error: "Download cancelled",
          };
        }
        continue;
      }

      const pendingDeletes = this.pendingDeletes.get(song.id);
      if (pendingDeletes && pendingDeletes.size > 0) {
        await Promise.allSettled(Array.from(pendingDeletes));
        if (signal?.aborted) {
          return {
            success: false,
            cancelled: true,
            error: "Download cancelled",
          };
        }
        continue;
      }

      const existing = this.inFlightDownloads.get(song.id);
      if (existing) {
        if (existing.cancelling) {
          // キャンセル後処理（cancelAsync / .tmp 削除）の完了を待ってから新規開始する
          await existing.promise;
          if (signal?.aborted) {
            return {
              success: false,
              cancelled: true,
              error: "Download cancelled",
            };
          }
          continue;
        }
        return this.attachCallerToEntry(existing, signal);
      }

      const controller = new AbortController();
      const entry: InFlightDownloadEntry = {
        promise: Promise.resolve({ success: false }),
        controller,
        activeCallers: 0,
        cancelling: false,
      };

      entry.promise = this.downloadSongInternal(song, controller.signal).finally(
        () => {
          if (this.inFlightDownloads.get(song.id) === entry) {
            this.inFlightDownloads.delete(song.id);
          }
        },
      );

      this.inFlightDownloads.set(song.id, entry);
      return this.attachCallerToEntry(entry, signal);
    }
  }

  private async downloadSongInternal(
    song: Song,
    signal?: AbortSignal,
  ): Promise<DownloadResult> {
    try {
      await this.ensureDownloadDirectory();

      if (signal?.aborted) {
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }

      // 旧バージョンでタイトル名から保存した既存ファイルも再利用する
      const existingPaths = await getLocalPaths(song.id);
      if (existingPaths.songPath) {
        const existingInfo = await FileSystem.getInfoAsync(
          existingPaths.songPath,
        );
        if (isValidExistingFile(existingInfo)) {
          console.log(`Song already downloaded: ${song.title}`);
          return { success: true };
        }
      }

      // ファイル名には曲IDを使用する（同名タイトルの曲が上書きされるのを防ぐ）
      const sanitizedId = sanitizeSongId(song.id);
      const localPath = `${this.DOWNLOAD_DIR}${sanitizedId}.mp3`;

      // 既にダウンロード済みかチェック（0 バイト破損ファイルは削除して再取得）
      const fileInfo = await FileSystem.getInfoAsync(localPath);

      if (isValidExistingFile(fileInfo)) {
        console.log(`Song already downloaded: ${song.title}`);
        // DBの状態も念のため更新（既存のアートワークパスは維持する）
        await setLocalPaths({
          songId: song.id,
          songPath: localPath,
          imagePath: existingPaths.imagePath,
          song,
        });
        return { success: true };
      }

      if (fileInfo.exists) {
        await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(
          () => {},
        );
      }

      // 新規ダウンロードの前にストレージの空き容量をチェック
      const freeSpace = await FileSystem.getFreeDiskStorageAsync();
      if (freeSpace < this.MINIMUM_FREE_SPACE) {
        return {
          success: false,
          error: "Not enough free storage space.",
        };
      }

      // `.tmp` 経由でアトミックに音声をダウンロード
      const audioResult = await this.downloadFileAtomically(
        song.song_path,
        localPath,
        signal,
      );

      if (!audioResult.success) {
        if (!audioResult.cancelled) {
          console.error(audioResult.error);
        }
        return audioResult;
      }

      // 画像もダウンロード（既存ファイルはキャンセル・DB失敗時に削除しないよう区別する）
      const { path: imageLocalPath, newlyCreated: isNewImage } =
        await this.downloadImage(song.image_path, song.id, signal);

      if (signal?.aborted) {
        await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(
          () => {},
        );
        if (imageLocalPath && isNewImage) {
          await FileSystem.deleteAsync(imageLocalPath, {
            idempotent: true,
          }).catch(() => {});
        }
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }

      // SQLite にローカルパスを保存（DB 保存失敗時は今回新規作成したファイルのみロールバック削除）
      try {
        await setLocalPaths({
          songId: song.id,
          songPath: localPath,
          imagePath: imageLocalPath,
          song,
        });
      } catch (dbError) {
        await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(
          () => {},
        );
        if (imageLocalPath && isNewImage) {
          await FileSystem.deleteAsync(imageLocalPath, {
            idempotent: true,
          }).catch(() => {});
        }
        throw dbError;
      }

      return { success: true };
    } catch (error) {
      if (signal?.aborted) {
        return {
          success: false,
          cancelled: true,
          error: "Download cancelled",
        };
      }
      console.error("Error downloading song:", error);

      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  }

  /**
   * ダウンロードした曲を削除
   * @param songId 削除する曲のID
   * @returns 削除結果
   */
  /**
   * 進行中のダウンロードを中断・完了待機し、削除後の DB 上書き復活を防ぐ
   */
  private async abortInFlightDownloads(songIds?: string[]): Promise<void> {
    const entries = songIds
      ? Array.from(new Set(songIds))
          .map((id) => this.inFlightDownloads.get(id))
          .filter((entry): entry is InFlightDownloadEntry => entry !== undefined)
      : Array.from(this.inFlightDownloads.values());

    if (entries.length === 0) {
      return;
    }

    for (const entry of entries) {
      entry.cancelling = true;
      entry.controller.abort();
    }
    await Promise.allSettled(entries.map((entry) => entry.promise));
  }

  async deleteSong(
    songId: string,
  ): Promise<{ success: boolean; error?: string }> {
    return this.trackPendingDeletes([songId], () =>
      this.deleteSongInternal(songId),
    );
  }

  private async deleteSongInternal(
    songId: string,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      await this.abortInFlightDownloads([songId]);
      const { songPath, imagePath } = await getLocalPaths(songId);

      if (songPath) {
        const fileInfo = await FileSystem.getInfoAsync(songPath);

        if (fileInfo.exists) {
          try {
            await FileSystem.deleteAsync(songPath, { idempotent: true });
          } catch (unlinkError) {
            console.error("Error unlinking file:", unlinkError);
            // ファイル削除に失敗した場合はDBを更新せずエラーを返す
            return {
              success: false,
              error: getErrorMessage(unlinkError),
            };
          }
        }
      }

      // 関連する画像ファイルも削除（ベストエフォート）
      if (imagePath) {
        const imageInfo = await FileSystem.getInfoAsync(imagePath);
        if (imageInfo.exists) {
          await FileSystem.deleteAsync(imagePath, { idempotent: true }).catch(
            () => {},
          );
        }
      }

      // SQLite のローカルパス情報をクリア
      await clearLocalPaths([songId]);

      return { success: true };
    } catch (error) {
      console.error("Error deleting song:", error);

      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  }

  /**
   * 複数曲のダウンロードを一括削除する（getSongPathsBatch + 並列削除 + clearLocalPaths 一括更新）
   */
  async deleteSongsBatch(
    songIds: string[],
    options?: BatchDeleteOptions,
  ): Promise<BatchDeleteResult> {
    if (songIds.length === 0) {
      return { success: true, deletedCount: 0, failedCount: 0 };
    }
    return this.trackPendingDeletes(songIds, () =>
      this.deleteSongsBatchInternal(songIds, options),
    );
  }

  private async deleteSongsBatchInternal(
    songIds: string[],
    options?: BatchDeleteOptions,
  ): Promise<BatchDeleteResult> {
    if (songIds.length === 0) {
      return { success: true, deletedCount: 0, failedCount: 0 };
    }

    const signal = options?.signal;
    const onProgress = options?.onProgress;

    if (signal?.aborted) {
      return {
        success: false,
        cancelled: true,
        deletedCount: 0,
        failedCount: 0,
        error: "Delete cancelled",
      };
    }

    try {
      await this.abortInFlightDownloads(songIds);
      if (signal?.aborted) {
        return {
          success: false,
          cancelled: true,
          deletedCount: 0,
          failedCount: 0,
          error: "Delete cancelled",
        };
      }

      const pathMap = await getSongPathsBatch(songIds);
      const clearedIds: string[] = [];
      let failedCount = 0;
      let completedCount = 0;
      let firstError: unknown = null;

      for (let i = 0; i < songIds.length; i += FILE_IO_CONCURRENCY) {
        if (signal?.aborted) {
          break;
        }

        const chunk = songIds.slice(i, i + FILE_IO_CONCURRENCY);
        const chunkResults = await Promise.all(
          chunk.map(async (songId) => {
            if (signal?.aborted) {
              return { songId, skipped: true, error: null };
            }

            const info = pathMap.get(songId);
            try {
              if (info?.localPath) {
                await FileSystem.deleteAsync(info.localPath, {
                  idempotent: true,
                });
              }
              if (info?.localImagePath) {
                await FileSystem.deleteAsync(info.localImagePath, {
                  idempotent: true,
                }).catch(() => {});
              }
              return { songId, skipped: false, error: null };
            } catch (err) {
              return { songId, skipped: false, error: err };
            }
          }),
        );

        for (const res of chunkResults) {
          if (res.skipped) {
            continue;
          }
          completedCount++;
          if (res.error === null) {
            clearedIds.push(res.songId);
          } else {
            failedCount++;
            if (firstError === null) {
              firstError = res.error;
            }
          }
        }

        onProgress?.(completedCount, songIds.length);
      }

      if (clearedIds.length > 0) {
        await clearLocalPaths(clearedIds);
      }

      if (signal?.aborted) {
        return {
          success: false,
          cancelled: true,
          deletedCount: clearedIds.length,
          failedCount,
          error: "Delete cancelled",
        };
      }

      if (failedCount > 0) {
        return {
          success: false,
          deletedCount: clearedIds.length,
          failedCount,
          error: getErrorMessage(firstError),
        };
      }

      return {
        success: true,
        deletedCount: clearedIds.length,
        failedCount: 0,
      };
    } catch (error) {
      console.error("Error batch deleting songs:", error);
      return {
        success: false,
        deletedCount: 0,
        failedCount: songIds.length,
        error: getErrorMessage(error),
      };
    }
  }

  /**
   * ダウンロード済みの曲一覧を取得
   * SQLite から songPath が設定されている曲を返す
   * @returns ダウンロード済みの曲一覧
   */
  async getDownloadedSongs(): Promise<Song[]> {
    try {
      // パフォーマンス改善（N+1問題の解消）のため、
      // FileSystem.getInfoAsyncによる実ファイルチェックは省略し、
      // SQLiteの情報を「真」として扱う（再生時等の呼び出し元でファイルが無ければ対処する方針）
      return await getDownloadedSongsFromDb();
    } catch (error) {
      console.error("Error getting downloaded songs:", error);
      return [];
    }
  }

  /**
   * 曲がダウンロード済みかどうかを確認
   * @param songId 確認する曲のID
   * @returns ダウンロード済みならtrue
   */
  async isSongDownloaded(songId: string): Promise<boolean> {
    try {
      const { songPath } = await getLocalPaths(songId);
      return songPath !== null;
    } catch (error) {
      console.error("Error checking if song is downloaded:", error);
      return false;
    }
  }

  /**
   * 曲のローカルパスを取得
   * @param songId 曲のID
   * @returns ローカルパス（存在しない場合はnull）
   */
  async getSongLocalPath(songId: string): Promise<string | null> {
    try {
      const { songPath } = await getLocalPaths(songId);
      return songPath;
    } catch (error) {
      console.error("Error getting song local path:", error);
      return null;
    }
  }

  /**
   * 複数曲のパス情報を一括取得する（N+1クエリの回避）
   * @param songIds 取得対象の曲ID配列
   * @returns songId をキーに { localPath, originalPath } を持つMap
   */
  async getSongPathsBatch(
    songIds: string[],
  ): Promise<Map<string, SongPathInfo>> {
    try {
      return await getSongPathsBatch(songIds);
    } catch (error) {
      console.error("Error getting song paths batch:", error);
      return new Map();
    }
  }

  /**
   * ダウンロード済み楽曲の合計サイズを取得（バイト単位）
   * @returns ダウンロード済み楽曲と画像の合計サイズ
   */
  async getDownloadedSongsSize(): Promise<number> {
    try {
      const files = await getDownloadedFiles();

      const paths = files.flatMap(({ songPath, imagePath }) =>
        [songPath, imagePath].filter((path): path is string => Boolean(path)),
      );

      const sizes = await runInChunks(paths, async (path) => {
        try {
          const fileInfo = await FileSystem.getInfoAsync(path);
          return fileInfo.exists && "size" in fileInfo ? fileInfo.size : 0;
        } catch (error) {
          // 1ファイルの情報取得失敗で合計値全体を失わないようにする
          console.error(`Error getting file info: ${path}`, error);
          return 0;
        }
      });

      return sizes.reduce((total, size) => total + size, 0);
    } catch (error) {
      console.error("Error getting downloaded songs size:", error);
      return 0;
    }
  }

  /**
   * `downloads/` および `downloads/images/` 配下の孤立ファイル（DB 未登録の残留ファイル・`.tmp`）を清掃する。
   * `inFlightDownloads` でダウンロード進行中のファイルは保護対象として誤削除を防ぐ。
   */
  async cleanupOrphanedFiles(): Promise<{ deletedCount: number }> {
    if (this.cleanupPromise) {
      // 実行中の GC に新しい孤立ファイルが追加された可能性があるため、完了後にもう一度走査する
      this.cleanupRequested = true;
      return this.cleanupPromise;
    }

    const run = async (): Promise<{ deletedCount: number }> => {
      let totalDeleted = 0;
      do {
        this.cleanupRequested = false;
        const result = await this.runCleanupOrphanedFiles();
        totalDeleted += result.deletedCount;
      } while (this.cleanupRequested);
      return { deletedCount: totalDeleted };
    };

    const promise = run().finally(() => {
      if (this.cleanupPromise === promise) {
        this.cleanupPromise = null;
      }
    });
    this.cleanupPromise = promise;
    return promise;
  }

  private async runCleanupOrphanedFiles(): Promise<{ deletedCount: number }> {
    if (typeof FileSystem.readDirectoryAsync !== "function") {
      return { deletedCount: 0 };
    }

    try {
      // DB 読み取り前に進行中 ID を固定する。読み取り中に完了したダウンロードも
      // 保護パスへ含めることで、DB スナップショットとの競合による誤削除を防ぐ。
      const inFlightSongIds = new Set(this.inFlightDownloads.keys());

      const dbFiles = await getDownloadedFiles();
      const protectedPaths = new Set<string>();

      for (const file of dbFiles) {
        if (file.songPath) {
          protectedPaths.add(file.songPath);
        }
        if (file.imagePath) {
          protectedPaths.add(file.imagePath);
        }
      }

      // ダウンロード進行中の曲ファイル・一時ファイル・アートワークは必ず保護する
      for (const inFlightSongId of [
        ...inFlightSongIds,
        ...this.inFlightDownloads.keys(),
      ]) {
        const sanitizedId = sanitizeSongId(inFlightSongId);
        const audioPath = `${this.DOWNLOAD_DIR}${sanitizedId}.mp3`;
        const imagePath = `${this.IMAGES_DIR}${sanitizedId}_artwork.jpg`;
        protectedPaths.add(audioPath);
        protectedPaths.add(`${audioPath}.tmp`);
        protectedPaths.add(imagePath);
        protectedPaths.add(`${imagePath}.tmp`);
      }

      const [downloadEntries, imageEntries] = await Promise.all([
        FileSystem.readDirectoryAsync(this.DOWNLOAD_DIR).catch(
          () => [] as string[],
        ),
        FileSystem.readDirectoryAsync(this.IMAGES_DIR).catch(
          () => [] as string[],
        ),
      ]);

      const orphanPaths: string[] = [];

      for (const entry of downloadEntries) {
        if (entry === "images") {
          continue;
        }
        const fullPath = `${this.DOWNLOAD_DIR}${entry}`;
        if (!protectedPaths.has(fullPath)) {
          orphanPaths.push(fullPath);
        }
      }

      for (const entry of imageEntries) {
        const fullPath = `${this.IMAGES_DIR}${entry}`;
        if (!protectedPaths.has(fullPath)) {
          orphanPaths.push(fullPath);
        }
      }

      if (orphanPaths.length === 0) {
        return { deletedCount: 0 };
      }

      const deletedFlags = await runInChunks(orphanPaths, async (path) => {
        try {
          await FileSystem.deleteAsync(path, { idempotent: true });
          return true;
        } catch (err) {
          console.error(`Error deleting orphaned file: ${path}`, err);
          return false;
        }
      });

      return {
        deletedCount: deletedFlags.filter(Boolean).length,
      };
    } catch (error) {
      console.error("Error cleaning up orphaned files:", error);
      return { deletedCount: 0 };
    }
  }

  /**
   * すべてのダウンロード済み曲を削除し、実ディレクトリ内の孤立ファイル・`.tmp` も清掃する
   * @returns 削除結果
   */
  async clearAllDownloads(): Promise<{ success: boolean; error?: string }> {
    if (this.clearAllPromise) {
      return this.clearAllPromise;
    }
    const promise = this.clearAllDownloadsInternal().finally(() => {
      if (this.clearAllPromise === promise) {
        this.clearAllPromise = null;
      }
    });
    this.clearAllPromise = promise;
    return promise;
  }

  private async clearAllDownloadsInternal(): Promise<{
    success: boolean;
    error?: string;
  }> {
    try {
      // 進行中のダウンロードがある場合は先に中断・完了待機して、全削除後の DB 再登録を防ぐ
      await this.abortInFlightDownloads();

      const files = await getDownloadedFiles();

      // 曲本体の削除に失敗したものは DB をクリアせず、次回に再試行できるようにする
      const results = await runInChunks(files, async (file) => {
        try {
          if (file.songPath) {
            await FileSystem.deleteAsync(file.songPath, { idempotent: true });
          }
          if (file.imagePath) {
            await FileSystem.deleteAsync(file.imagePath, {
              idempotent: true,
            }).catch(() => {});
          }
          return { id: file.id, error: null };
        } catch (error) {
          return { id: file.id, error };
        }
      });

      const clearedIds = results
        .filter((result) => result.error === null)
        .map((result) => result.id);

      await clearLocalPaths(clearedIds);

      const failure = results.find((result) => result.error !== null);
      if (failure) {
        return {
          success: false,
          error: getErrorMessage(failure.error),
        };
      }

      // DB 未登録の孤立ファイル・途中クラッシュ由来の .tmp も実ディレクトリから清掃
      await this.cleanupOrphanedFiles();

      return { success: true };
    } catch (error) {
      console.error("Error clearing all downloads:", error);

      return {
        success: false,
        error: getErrorMessage(error),
      };
    }
  }
}
