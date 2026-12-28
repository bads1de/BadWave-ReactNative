import { eq, and, inArray, sql } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { likedSongs } from "@/lib/db/schema";
import {
  chunkArray,
  getStaleIds,
  LIKED_SONG_UPSERT_CHUNK_SIZE,
  DELETE_ID_CHUNK_SIZE,
} from "@/lib/db/batchUtils";
import { CACHED_QUERIES, SUPABASE_TABLES } from "@/constants";
import { queryKeys } from "@/constants/queryKeys";
import {
  fetchAllRows,
  throwIfSyncAborted,
} from "@/lib/utils/fetchAllRows";
import { useSyncBase } from "./useSyncBase";

/**
 * Supabase からいいねデータを取得し、ローカル SQLite に同期するフック
 *
 * @param userId ユーザーID
 */
export function useSyncLikedSongs(userId?: string) {
  return useSyncBase({
    queryKey: [CACHED_QUERIES.likedSongs, "sync", userId],
    queryFn: async (signal) => {
      if (!userId) {
        return { synced: 0, skipped: true };
      }

      const remoteLikes = await fetchAllRows(
        (from, to) =>
          supabase
            .from(SUPABASE_TABLES.likedSongsRegular)
            .select("song_id, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: true })
            .order("song_id", { ascending: true })
            .range(from, to),
        { signal },
      );

      if (!remoteLikes) {
        return { synced: 0, skipped: true };
      }

      if (remoteLikes.length === 0) {
        throwIfSyncAborted(signal);
        db.transaction((tx) => {
          tx.delete(likedSongs).where(eq(likedSongs.userId, userId)).run();
        });
        return { synced: 0 };
      }

      const now = new Date().toISOString();
      const valuesToInsert = remoteLikes.map((like) => ({
        userId,
        songId: like.song_id,
        likedAt: like.created_at ?? now,
      }));
      const remoteSongIds = remoteLikes.map((like) => like.song_id);

      throwIfSyncAborted(signal);
      db.transaction((tx) => {
        const existingRows = tx
          .select({ songId: likedSongs.songId })
          .from(likedSongs)
          .where(eq(likedSongs.userId, userId))
          .all();

        for (const chunk of chunkArray(
          valuesToInsert,
          LIKED_SONG_UPSERT_CHUNK_SIZE
        )) {
          tx.insert(likedSongs)
            .values(chunk)
            .onConflictDoUpdate({
              target: [likedSongs.userId, likedSongs.songId],
              set: {
                likedAt: sql`excluded.liked_at`,
              },
            })
            .run();
        }

        const staleSongIds = getStaleIds(
          existingRows.map((row) => row.songId),
          remoteSongIds
        );

        for (const idChunk of chunkArray(staleSongIds, DELETE_ID_CHUNK_SIZE)) {
          tx.delete(likedSongs)
            .where(
              and(
                eq(likedSongs.userId, userId),
                inArray(likedSongs.songId, idChunk)
              )
            )
            .run();
        }
      });

      return { synced: remoteLikes.length };
    },
    invalidateQueryKey: queryKeys.likedSongs(userId),
  });
}

export default useSyncLikedSongs;
