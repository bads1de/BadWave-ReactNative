import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { songs } from "@/lib/db/schema";
import { mapSongToRow } from "@/lib/utils/songMapper";
import Song from "@/types";

interface SetLocalPathsInput {
  songId: string;
  songPath: string | null;
  imagePath: string | null;
  /** SQLite に曲行が未存在の場合（公開プレイリスト等）に作成するための元データ */
  song?: Song;
}

/**
 * 曲のローカル保存パスを SQLite に保存する。
 *
 * - imagePath が null の場合は既存の画像パスを保持する（画像ダウンロード失敗時に既存アートワークを消さないため）。
 * - 対象行が SQLite に未存在の場合は song データから作成して再更新する。
 * - それでも 0 件更新の場合は例外を投げ、呼び出し元でダウンロード済みファイルをロールバックさせる。
 */
const setLocalPaths = async ({
  songId,
  songPath,
  imagePath,
  song,
}: SetLocalPathsInput): Promise<void> => {
  const updateData: {
    songPath: string | null;
    downloadedAt: Date | null;
    imagePath?: string | null;
  } = {
    songPath,
    downloadedAt: songPath ? new Date() : null,
  };

  if (imagePath) {
    updateData.imagePath = imagePath;
  }

  db.transaction((tx) => {
    const firstResult = tx
      .update(songs)
      .set(updateData)
      .where(eq(songs.id, songId))
      .run();

    if (firstResult.changes > 0) {
      return;
    }

    if (songPath !== null && song) {
      tx.insert(songs)
        .values({
          ...mapSongToRow(song),
          id: songId,
          songPath,
          downloadedAt: updateData.downloadedAt,
          ...(imagePath ? { imagePath } : {}),
        })
        .onConflictDoNothing()
        .run();

      const retryResult = tx
        .update(songs)
        .set(updateData)
        .where(eq(songs.id, songId))
        .run();

      if (retryResult.changes > 0) {
        return;
      }
    }

    throw new Error(`Song not found in local database: ${songId}`);
  });
};

export default setLocalPaths;
