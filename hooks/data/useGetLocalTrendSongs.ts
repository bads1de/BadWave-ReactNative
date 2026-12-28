import { useQuery } from "@tanstack/react-query";
import { eq, inArray, desc } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { songs, sectionCache } from "@/lib/db/schema";
import { SONG_LIST_COLUMNS } from "@/lib/db/songColumns";
import { CACHE_CONFIG, CACHED_QUERIES } from "@/constants";
import { mapSongRowToSong } from "@/lib/utils/songMapper";
import Song from "@/types";

/**
 * トレンド曲をローカルSQLiteから取得するフック（Local-First）
 * sectionCache テーブルからIDリストを取得し、songs テーブルから実データを取得
 */
export function useGetLocalTrendSongs(
  period: "all" | "month" | "week" | "day" = "all",
) {
  const cacheKey = `trend_${period}`;

  return useQuery({
    queryKey: [CACHED_QUERIES.trendsSongs, period, "local"],
    queryFn: async (): Promise<Song[]> => {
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
        .where(inArray(songs.id, songIds))
        .orderBy(desc(songs.playCount));

      return result.map((row) => mapSongRowToSong(row));
    },
    staleTime: CACHE_CONFIG.staleTime,
    gcTime: CACHE_CONFIG.gcTime,
    refetchOnMount: "always",
    networkMode: "always",
  });
}

export default useGetLocalTrendSongs;
