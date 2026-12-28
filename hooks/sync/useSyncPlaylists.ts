import { and, eq, inArray, sql } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { playlists, playlistSongs } from "@/lib/db/schema";
import {
  chunkArray,
  getStaleIds,
  PLAYLIST_UPSERT_CHUNK_SIZE,
  PLAYLIST_SONG_UPSERT_CHUNK_SIZE,
  DELETE_ID_CHUNK_SIZE,
} from "@/lib/db/batchUtils";
import { CACHED_QUERIES, SUPABASE_TABLES } from "@/constants";
import { queryKeys } from "@/constants/queryKeys";
import {
  fetchAllRows,
  throwIfSyncAborted,
} from "@/lib/utils/fetchAllRows";
import { mapPlaylistToRow } from "@/lib/db/playlistMapper";
import { useSyncBase } from "./useSyncBase";

interface RemotePlaylistSongRow {
  id: string;
  playlist_id: string;
  song_id: string;
  created_at: string;
}

const PLAYLIST_ID_FILTER_CHUNK_SIZE = 50;

/**
 * Supabase からプレイリストデータを取得し、ローカル SQLite に同期するフック
 *
 * @param userId ユーザーID
 */
export function useSyncPlaylists(userId?: string) {
  return useSyncBase({
    queryKey: [CACHED_QUERIES.playlists, "sync", userId],
    queryFn: async (signal) => {
      if (!userId) {
        return { synced: 0, skipped: true };
      }

      const remotePlaylists = await fetchAllRows(
        (from, to) =>
          supabase
            .from(SUPABASE_TABLES.playlists)
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        { signal },
      );

      if (remotePlaylists.length === 0) {
        throwIfSyncAborted(signal);
        db.transaction((tx) => {
          const existingPlaylists = tx
            .select({ id: playlists.id })
            .from(playlists)
            .where(eq(playlists.userId, userId))
            .all();
          const existingPlaylistIds = existingPlaylists.map((p) => p.id);

          for (const idChunk of chunkArray(
            existingPlaylistIds,
            DELETE_ID_CHUNK_SIZE
          )) {
            tx.delete(playlistSongs)
              .where(inArray(playlistSongs.playlistId, idChunk))
              .run();
          }

          tx.delete(playlists).where(eq(playlists.userId, userId)).run();
        });
        return { synced: 0 };
      }

      const playlistsToInsert = remotePlaylists.map(mapPlaylistToRow);
      const remotePlaylistIds = remotePlaylists.map((p) => p.id);
      const remotePlaylistSongs: RemotePlaylistSongRow[] = [];
      for (const playlistIdChunk of chunkArray(
        remotePlaylistIds,
        PLAYLIST_ID_FILTER_CHUNK_SIZE,
      )) {
        const rows = await fetchAllRows<RemotePlaylistSongRow>(
          (from, to) =>
            supabase
              .from(SUPABASE_TABLES.playlistSongs)
              .select("id, playlist_id, song_id, created_at")
              .in("playlist_id", playlistIdChunk)
              .order("playlist_id", { ascending: true })
              .order("id", { ascending: true })
              .range(from, to),
          { signal },
        );
        remotePlaylistSongs.push(...rows);
      }

      const allSongsToInsert = remotePlaylistSongs.map((song) => ({
        id: song.id,
        playlistId: song.playlist_id,
        songId: song.song_id,
        addedAt: song.created_at,
      }));
      const validPlaylistSongIds = remotePlaylistSongs.map((song) => song.id);

      throwIfSyncAborted(signal);
      db.transaction((tx) => {
        const existingPlaylists = tx
          .select({ id: playlists.id })
          .from(playlists)
          .where(eq(playlists.userId, userId))
          .all();
        const existingPlaylistIds = existingPlaylists.map((p) => p.id);

        const existingPlaylistSongIds: string[] = [];
        for (const playlistIdChunk of chunkArray(
          remotePlaylistIds,
          DELETE_ID_CHUNK_SIZE
        )) {
          const rows = tx
            .select({ id: playlistSongs.id })
            .from(playlistSongs)
            .where(inArray(playlistSongs.playlistId, playlistIdChunk))
            .all();
          for (const row of rows) {
            existingPlaylistSongIds.push(row.id);
          }
        }

        for (const chunk of chunkArray(
          playlistsToInsert,
          PLAYLIST_UPSERT_CHUNK_SIZE
        )) {
          tx.insert(playlists)
            .values(chunk)
            .onConflictDoUpdate({
              target: playlists.id,
              set: {
                title: sql`excluded.title`,
                imagePath: sql`excluded.image_path`,
                isPublic: sql`excluded.is_public`,
              },
            })
            .run();
        }

        for (const chunk of chunkArray(
          allSongsToInsert,
          PLAYLIST_SONG_UPSERT_CHUNK_SIZE
        )) {
          tx.insert(playlistSongs)
            .values(chunk)
            .onConflictDoUpdate({
              target: playlistSongs.id,
              set: {
                songId: sql`excluded.song_id`,
                addedAt: sql`excluded.added_at`,
              },
            })
            .run();
        }

        const stalePlaylistSongIds = getStaleIds(
          existingPlaylistSongIds,
          validPlaylistSongIds
        );
        for (const idChunk of chunkArray(
          stalePlaylistSongIds,
          DELETE_ID_CHUNK_SIZE
        )) {
          tx.delete(playlistSongs)
            .where(inArray(playlistSongs.id, idChunk))
            .run();
        }

        const stalePlaylistIds = getStaleIds(
          existingPlaylistIds,
          remotePlaylistIds
        );
        for (const idChunk of chunkArray(
          stalePlaylistIds,
          DELETE_ID_CHUNK_SIZE
        )) {
          // 削除されるプレイリスト配下の孤立 playlist_songs を先に削除する
          tx.delete(playlistSongs)
            .where(inArray(playlistSongs.playlistId, idChunk))
            .run();
          tx.delete(playlists)
            .where(
              and(eq(playlists.userId, userId), inArray(playlists.id, idChunk))
            )
            .run();
        }
      });

      return { synced: remotePlaylists.length };
    },
    invalidateQueryKeys: [
      queryKeys.playlists(userId),
      [CACHED_QUERIES.playlistById],
      [CACHED_QUERIES.playlistSongs],
      [CACHED_QUERIES.playlistStatus],
    ],
  });
}

export default useSyncPlaylists;
