import { db } from "@/lib/db/client";
import {
  likedSongs,
  playlistSongs,
  playlists,
  sectionCache,
} from "@/lib/db/schema";

/**
 * サインアウト時にユーザー固有のローカルキャッシュデータを削除する。
 * オフライン再生用キャッシュ（songs / spotlights）やダウンロード済みファイルは維持する。
 */
export async function clearUserLocalData(): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(playlistSongs);
    await tx.delete(playlists);
    await tx.delete(likedSongs);
    await tx.delete(sectionCache);
  });
}
