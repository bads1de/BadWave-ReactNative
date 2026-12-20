/**
 * SQLite のバッチ書き込み・差分削除ユーティリティ
 *
 * 各チャンクサイズは旧 SQLite のバインド変数上限 (999) を下回る安全値に設定している。
 */
export const SONG_UPSERT_CHUNK_SIZE = 50; // 16カラム × 50 = 800変数
export const SPOTLIGHT_UPSERT_CHUNK_SIZE = 100; // 8カラム × 100 = 800変数
export const PLAYLIST_UPSERT_CHUNK_SIZE = 100; // 6カラム × 100 = 600変数
export const PLAYLIST_SONG_UPSERT_CHUNK_SIZE = 200; // 4カラム × 200 = 800変数
export const LIKED_SONG_UPSERT_CHUNK_SIZE = 200; // 3カラム × 200 = 600変数
export const DELETE_ID_CHUNK_SIZE = 500; // 1カラム × 500 = 500変数

/**
 * 配列を指定サイズのチャンクに分割する
 */
export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError(`chunkSize must be a positive integer, got ${chunkSize}`);
  }

  if (items.length === 0) {
    return [];
  }

  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * ローカルに存在するがリモートに存在しない ID を O(N) で抽出する（重複排除）
 */
export function getStaleIds(
  localIds: readonly string[],
  remoteIds: readonly string[]
): string[] {
  if (localIds.length === 0) {
    return [];
  }

  const remoteIdSet = new Set(remoteIds);
  const seen = new Set<string>();
  const staleIds: string[] = [];

  for (const id of localIds) {
    if (!remoteIdSet.has(id) && !seen.has(id)) {
      seen.add(id);
      staleIds.push(id);
    }
  }

  return staleIds;
}

/**
 * 大量チャンク処理の合間にイベントループへ制御を戻す
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
