import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { playlists, playlistSongs } from "@/lib/db/schema";

/**
 * 指定された曲がどのプレイリストに含まれているかを SQLite から取得する（ローカルファースト）
 *
 * @param {string} songId 曲のID
 * @param {string} userId ユーザーID
 * @returns {Promise<string[]>} 曲が含まれるプレイリストIDの配列（重複排除済み）
 */
const getSongPlaylistStatus = async (
  songId: string,
  userId: string
): Promise<string[]> => {
  if (!songId || !userId) {
    return [];
  }

  try {
    const rows = await db
      .select({ playlistId: playlistSongs.playlistId })
      .from(playlistSongs)
      .innerJoin(playlists, eq(playlistSongs.playlistId, playlists.id))
      .where(
        and(eq(playlistSongs.songId, songId), eq(playlists.userId, userId))
      );

    return Array.from(new Set(rows.map((row) => row.playlistId)));
  } catch (error) {
    console.error("[PlaylistStatus] Failed to read from SQLite:", error);
    return [];
  }
};

export default getSongPlaylistStatus;
