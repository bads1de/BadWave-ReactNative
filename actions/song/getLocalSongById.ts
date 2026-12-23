import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { songs } from "@/lib/db/schema";
import { mapSongRowToSong } from "@/lib/utils/songMapper";
import Song from "@/types";

/**
 * ローカル SQLite から特定の楽曲を 1 件取得する
 * （アプリ再起動後のネイティブ再生キュー復元時などのフォールバックにも使用）
 */
export async function getLocalSongById(songId: string): Promise<Song | null> {
  if (!songId) {
    return null;
  }

  const result = await db
    .select()
    .from(songs)
    .where(eq(songs.id, songId))
    .limit(1);

  if (result.length === 0) {
    return null;
  }

  return mapSongRowToSong(result[0]);
}

export default getLocalSongById;
