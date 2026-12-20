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
  db.transaction((tx) => {
    tx.delete(playlistSongs).run();
    tx.delete(playlists).run();
    tx.delete(likedSongs).run();
    tx.delete(sectionCache).run();
  });
}
