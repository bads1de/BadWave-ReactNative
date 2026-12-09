import React, { ReactNode, useEffect, useRef } from "react";
import { QueryClient, onlineManager } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { CACHE_CONFIG } from "@/constants";
import { mmkvPersister } from "@/lib/storage/mmkv-persister";
import { storage } from "@/lib/storage/mmkv-storage";
import { expoDb } from "@/lib/db/client";

export const SQLITE_VACUUM_STORAGE_KEY = "@last_sqlite_vacuum_at";
export const SQLITE_VACUUM_INTERVAL_MS = 1000 * 60 * 60 * 24 * 7;
export const STORAGE_OPTIMIZATION_DELAY_MS = 15000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: CACHE_CONFIG.staleTime,
      gcTime: CACHE_CONFIG.gcTime,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
    },
  },
});

interface QueryProviderProps {
  children: ReactNode;
}

/**
 * React Query (TanStack Query) の設定と永続化を管理するプロバイダー
 */
export function QueryProvider({ children }: QueryProviderProps) {
  const optimizationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (optimizationTimerRef.current) {
        clearTimeout(optimizationTimerRef.current);
        optimizationTimerRef.current = null;
      }
    };
  }, []);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: mmkvPersister,
        maxAge: 1000 * 60 * 60 * 24, // 24時間
      }}
      // キャッシュが復元された後の処理
      onSuccess={async () => {
        if (optimizationTimerRef.current) {
          clearTimeout(optimizationTimerRef.current);
        }

        // バックグラウンドでの SQLite 最適化処理（初期同期と競合しないよう遅延）
        optimizationTimerRef.current = setTimeout(async () => {
          optimizationTimerRef.current = null;
          try {
            const lastVacuumStr = storage.getString(SQLITE_VACUUM_STORAGE_KEY);
            const lastVacuumAt = lastVacuumStr ? Number(lastVacuumStr) : 0;
            const now = Date.now();
            const shouldVacuum =
              !Number.isFinite(lastVacuumAt) ||
              lastVacuumAt <= 0 ||
              now - lastVacuumAt >= SQLITE_VACUUM_INTERVAL_MS;

            if (shouldVacuum) {
              await expoDb.execAsync("VACUUM;");
              storage.set(SQLITE_VACUUM_STORAGE_KEY, String(now));
              console.log("[Storage Optimization]: SQLite VACUUM completed.");
            } else {
              await expoDb.execAsync("PRAGMA optimize;");
            }
          } catch (e) {
            console.error("[Storage Optimization Failed]:", e);
          }
        }, STORAGE_OPTIMIZATION_DELAY_MS);

        // オンラインの場合、一時停止されたミューテーションを再開
        if (onlineManager.isOnline()) {
          await queryClient.resumePausedMutations();
        }
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
