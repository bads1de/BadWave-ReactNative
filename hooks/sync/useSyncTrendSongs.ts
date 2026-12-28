import { supabase } from "@/lib/supabase";
import { CACHED_QUERIES, SUPABASE_TABLES } from "@/constants";
import { useSyncBase } from "./useSyncBase";
import { upsertSectionCache } from "@/lib/db/sectionCacheUtils";
import { getTrendDateFilter } from "@/lib/utils/trendFilter";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { throwIfSyncAborted } from "@/lib/utils/fetchAllRows";

/**
 * トレンド曲のIDリストをSupabaseから取得し、sectionCacheに保存する同期フック
 */
export function useSyncTrendSongs(
  period: "all" | "month" | "week" | "day" = "all",
) {
  const cacheKey = `trend_${period}`;

  return useSyncBase({
    queryKey: [CACHED_QUERIES.trendsSongs, period, "sync"],
    queryFn: async (signal) => {
      const dateFilter = getTrendDateFilter(period);

      // PostgREST ビルダーは .order() で内部 URL をミューテートするため、
      // リトライ時のパラメータ重複を防ぐ目的で試行ごとに新しく構築する
      const trendData = await runQuery(
        async () => {
          let query = supabase.from(SUPABASE_TABLES.songs).select("id");
          if (dateFilter) {
            query = query.gte("created_at", dateFilter);
          }
          return query.order("count", { ascending: false }).limit(10);
        },
        { purpose: "read" },
      );

      if (!trendData) {
        return { synced: 0, skipped: true };
      }

      if (trendData.length === 0) {
        return { synced: 0 };
      }

      throwIfSyncAborted(signal);
      const songIds = trendData.map((s) => s.id);
      await upsertSectionCache(cacheKey, songIds);

      return { synced: songIds.length };
    },
    invalidateQueryKey: [CACHED_QUERIES.trendsSongs, period, "local"],
  });
}

export default useSyncTrendSongs;
