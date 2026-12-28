import { supabase } from "@/lib/supabase";
import { CACHED_QUERIES } from "@/constants";
import { useSyncBase } from "./useSyncBase";
import { upsertSectionCache } from "@/lib/db/sectionCacheUtils";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { throwIfSyncAborted } from "@/lib/utils/fetchAllRows";

/**
 * おすすめ曲のIDリストをSupabaseから取得し、sectionCacheに保存する同期フック
 */
export function useSyncRecommendations(userId?: string) {
  const cacheKey = userId
    ? `home_recommendations_${userId}`
    : "home_recommendations";

  return useSyncBase({
    queryKey: [CACHED_QUERIES.getRecommendations, userId, "sync"],
    queryFn: async (signal) => {
      if (!userId) {
        return { synced: 0, skipped: true };
      }

      const recData = await runQuery(
        async () =>
          supabase.rpc("get_recommendations", {
            p_user_id: userId,
            p_limit: 10,
          }),
        { purpose: "read" },
      );

      if (!recData) {
        return { synced: 0, skipped: true };
      }

      if (recData.length === 0) {
        return { synced: 0 };
      }

      throwIfSyncAborted(signal);
      const songIds = recData.map((s: { id: string }) => s.id);
      await upsertSectionCache(cacheKey, songIds);

      return { synced: songIds.length };
    },
    invalidateQueryKey: [CACHED_QUERIES.getRecommendations, userId, "local"],
  });
}

export default useSyncRecommendations;
