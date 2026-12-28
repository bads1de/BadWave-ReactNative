import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { throwIfSyncAborted } from "@/lib/utils/fetchAllRows";

export interface SyncResult {
  synced: number;
  skipped?: boolean;
}

interface UseSyncBaseOptions {
  /** 同期用のクエリキー */
  queryKey: readonly unknown[];
  /** 同期処理の関数（AbortSignal で旧クエリの更新を中断可能） */
  queryFn: (signal?: AbortSignal) => Promise<SyncResult>;
  /** 同期完了後に無効化するクエリキー (単数) */
  invalidateQueryKey?: readonly unknown[];
  /** 同期完了後に無効化するクエリキー一覧 (複数) */
  invalidateQueryKeys?: readonly (readonly unknown[])[];
  /** クエリを有効にする条件（デフォルト: false） */
  enabled?: boolean;
}

/**
 * 同期Hook共通ベース
 *
 * useSyncSongs, useSyncLikedSongs, useSyncPlaylists, useSyncSpotlights,
 * useSyncTrendSongs, useSyncRecommendations で重複していた
 * useQuery設定、戻り値、無効化処理を共通化。
 */
export function useSyncBase({
  queryKey,
  queryFn,
  invalidateQueryKey,
  invalidateQueryKeys,
  enabled = false,
}: UseSyncBaseOptions) {
  const queryClient = useQueryClient();

  const keysToInvalidate = useMemo(() => {
    if (invalidateQueryKeys && invalidateQueryKeys.length > 0) {
      return invalidateQueryKeys;
    }
    return invalidateQueryKey ? [invalidateQueryKey] : [];
  }, [invalidateQueryKey, invalidateQueryKeys]);

  const queryFnRef = useRef(queryFn);
  const invalidateKeysRef = useRef(keysToInvalidate);
  useEffect(() => {
    queryFnRef.current = queryFn;
    invalidateKeysRef.current = keysToInvalidate;
  }, [queryFn, keysToInvalidate]);

  const wrappedQueryFn = useCallback(
    async (context?: { signal?: AbortSignal }): Promise<SyncResult> => {
      const signal = context?.signal;
      const result = await queryFnRef.current(signal);
      throwIfSyncAborted(signal);
      if (!result.skipped && invalidateKeysRef.current.length > 0) {
        await Promise.all(
          invalidateKeysRef.current.map((key) =>
            queryClient.invalidateQueries({ queryKey: key }),
          ),
        );
      }
      return result;
    },
    [queryClient],
  );

  const { data, isFetching, error, refetch } = useQuery({
    queryKey,
    queryFn: wrappedQueryFn,
    // triggerSync (refetch) は staleTime を無視して常に強制実行される。
    // 自動同期のクールダウンは SyncProvider の AUTO_SYNC_COOLDOWN_MS で一元管理する。
    staleTime: 0,
    refetchOnWindowFocus: false,
    enabled,
  });

  return {
    syncedCount: data?.synced ?? 0,
    isSyncing: isFetching,
    syncError: error,
    triggerSync: refetch,
  };
}
