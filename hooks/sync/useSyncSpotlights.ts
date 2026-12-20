import { sql } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { spotlights } from "@/lib/db/schema";
import {
  chunkArray,
  SPOTLIGHT_UPSERT_CHUNK_SIZE,
  yieldToEventLoop,
} from "@/lib/db/batchUtils";
import { CACHED_QUERIES, SUPABASE_TABLES } from "@/constants";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { useSyncBase } from "./useSyncBase";

/**
 * スポットライトをSupabaseから取得し、SQLiteに同期するフック
 */
export function useSyncSpotlights() {
  return useSyncBase({
    queryKey: [CACHED_QUERIES.spotlights, "sync"],
    queryFn: async () => {
      const remoteSpotlights = await runQuery(
        async () =>
          supabase
            .from(SUPABASE_TABLES.spotlights)
            .select("*")
            .order("created_at", { ascending: false }),
        { purpose: "read" },
      );

      if (!remoteSpotlights) {
        return { synced: 0, skipped: true };
      }

      if (remoteSpotlights.length === 0) {
        return { synced: 0 };
      }

      const valuesToInsert = remoteSpotlights.map((spot) => ({
        id: spot.id,
        title: spot.title,
        author: spot.author,
        description: spot.description,
        genre: spot.genre,
        originalVideoPath: spot.video_path,
        originalThumbnailPath: spot.thumbnail_path,
        createdAt: spot.created_at,
      }));
      const chunks = chunkArray(valuesToInsert, SPOTLIGHT_UPSERT_CHUNK_SIZE);

      for (let i = 0; i < chunks.length; i++) {
        db.insert(spotlights)
          .values(chunks[i])
          .onConflictDoUpdate({
            target: spotlights.id,
            set: {
              title: sql`excluded.title`,
              author: sql`excluded.author`,
              description: sql`excluded.description`,
              genre: sql`excluded.genre`,
              originalVideoPath: sql`excluded.original_video_path`,
              originalThumbnailPath: sql`excluded.original_thumbnail_path`,
            },
          })
          .run();

        if (i < chunks.length - 1) {
          await yieldToEventLoop();
        }
      }

      return { synced: remoteSpotlights.length };
    },
    invalidateQueryKey: [CACHED_QUERIES.spotlights, "local"],
  });
}

export default useSyncSpotlights;
