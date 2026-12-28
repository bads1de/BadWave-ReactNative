import { sql } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { songs } from "@/lib/db/schema";
import {
  chunkArray,
  SONG_UPSERT_CHUNK_SIZE,
  yieldToEventLoop,
} from "@/lib/db/batchUtils";
import { CACHED_QUERIES, SUPABASE_TABLES } from "@/constants";
import {
  fetchAllRows,
  throwIfSyncAborted,
} from "@/lib/utils/fetchAllRows";
import { mapSongToRow } from "@/lib/utils/songMapper";
import { useSyncBase } from "./useSyncBase";

/**
 * Supabase の楽曲データを SQLite に同期するフック
 * バックグラウンドで動作し、完了後にローカルクエリを更新
 */
export function useSyncSongs() {
  return useSyncBase({
    queryKey: [CACHED_QUERIES.songs, "sync"],
    queryFn: async (signal) => {
      // Supabase から全楽曲をページ取得（max-rows 制限対応・リトライ付き）
      const remoteSongs = await fetchAllRows(
        (from, to) =>
          supabase
            .from(SUPABASE_TABLES.songs)
            .select("*")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        { signal },
      );

      if (!remoteSongs) {
        return { synced: 0, skipped: true };
      }

      if (remoteSongs.length === 0) {
        return { synced: 0 };
      }

      // SQLite にチャンク分割して Upsert（バインド変数上限超過・長時間ブロック防止）
      const valuesToInsert = remoteSongs.map(mapSongToRow);
      const chunks = chunkArray(valuesToInsert, SONG_UPSERT_CHUNK_SIZE);

      for (let i = 0; i < chunks.length; i++) {
        throwIfSyncAborted(signal);
        db.insert(songs)
          .values(chunks[i])
          .onConflictDoUpdate({
            target: songs.id,
            set: {
              title: sql`excluded.title`,
              author: sql`excluded.author`,
              originalSongPath: sql`excluded.original_song_path`,
              originalImagePath: sql`excluded.original_image_path`,
              originalVideoPath: sql`excluded.original_video_path`,
              duration: sql`excluded.duration`,
              genre: sql`excluded.genre`,
              lyrics: sql`excluded.lyrics`,
              playCount: sql`excluded.play_count`,
              likeCount: sql`excluded.like_count`,
            },
          })
          .run();

        if (i < chunks.length - 1) {
          await yieldToEventLoop();
        }
      }

      return { synced: remoteSongs.length };
    },
    // 並列同期された likedSongs / playlistSongs 等が先に INNER JOIN songs して欠落キャッシュを
    // 作っていても、songs 同期完了時にまとめて再取得できるよう依存クエリを無効化する
    invalidateQueryKeys: [
      [CACHED_QUERIES.songs, "local"],
      [CACHED_QUERIES.song, "local"],
      [CACHED_QUERIES.likedSongs],
      [CACHED_QUERIES.playlistSongs],
      [CACHED_QUERIES.trendsSongs],
      [CACHED_QUERIES.getRecommendations],
    ],
  });
}
