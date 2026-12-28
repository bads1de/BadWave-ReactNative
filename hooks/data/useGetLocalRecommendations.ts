import { useQuery } from "@tanstack/react-query";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { songs, sectionCache } from "@/lib/db/schema";
import { SONG_LIST_COLUMNS } from "@/lib/db/songColumns";
import { CACHE_CONFIG, CACHED_QUERIES } from "@/constants";
import { mapSongRowToSong } from "@/lib/utils/songMapper";
import Song from "@/types";

/**
 * おすすめ曲をローカルSQLiteから取得するフック（Local-First）
 */
export function useGetLocalRecommendations(userId?: string) {
  const cacheKey = userId
    ? `home_recommendations_${userId}`
    : "home_recommendations";

  return useQuery({
    queryKey: [CACHED_QUERIES.getRecommendations, userId, "local"],
    queryFn: async (): Promise<Song[]> => {
      if (!userId) {
        return [];
      }

      // 1. sectionCache から曲IDリストを取得
      const cacheResult = await db
        .select()
        .from(sectionCache)
        .where(eq(sectionCache.key, cacheKey))
        .limit(1);

      if (cacheResult.length === 0 || !cacheResult[0].itemIds) {
        return [];
      }

      const songIds = cacheResult[0].itemIds as string[];
      if (songIds.length === 0) {
        return [];
      }

      // 2. songs テーブルから実データを取得（lyrics は一覧では除外）
      const result = await db
        .select(SONG_LIST_COLUMNS)
        .from(songs)
        .where(inArray(songs.id, songIds));

      return result.map((row) =>
        mapSongRowToSong(row, { preferOriginalPaths: true }),
      );
    },
    staleTime: CACHE_CONFIG.staleTime,
    gcTime: CACHE_CONFIG.gcTime,
    enabled: !!userId,
    refetchOnMount: "always",
    networkMode: "always",
  });
}

export default useGetLocalRecommendations;
