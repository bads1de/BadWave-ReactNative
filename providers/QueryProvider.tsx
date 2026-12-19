import React, { ReactNode, useEffect, useRef } from "react";
import {
  Query,
  QueryClient,
  defaultShouldDehydrateQuery,
  onlineManager,
} from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { CACHE_CONFIG, CACHED_QUERIES } from "@/constants";
import {
  AUTH_ERRORS,
  LIKE_ERRORS,
  NETWORK_ERRORS,
  PLAYLIST_ERRORS,
} from "@/constants/errorMessages";
import { mmkvPersister } from "@/lib/storage/mmkv-persister";
import { storage } from "@/lib/storage/mmkv-storage";
import { expoDb } from "@/lib/db/client";

export const SQLITE_VACUUM_STORAGE_KEY = "@last_sqlite_vacuum_at";
export const SQLITE_VACUUM_INTERVAL_MS = 1000 * 60 * 60 * 24 * 7;
export const STORAGE_OPTIMIZATION_DELAY_MS = 15000;

const MAX_QUERY_RETRIES = 2;

const PERSISTABLE_QUERY_KEYS = new Set<string>([
  CACHED_QUERIES.user,
  CACHED_QUERIES.getPublicPlaylists,
  CACHED_QUERIES.topPlayedSongs,
  CACHED_QUERIES.songsByGenre,
]);

const NON_PERSISTABLE_SEGMENTS = new Set<unknown>([
  "local",
  "sync",
  CACHED_QUERIES.search,
]);

const NON_RETRYABLE_ERROR_MESSAGES = [
  NETWORK_ERRORS.RETRY_EXHAUSTED,
  NETWORK_ERRORS.OFFLINE,
  AUTH_ERRORS.SESSION_REQUIRED,
  AUTH_ERRORS.USER_ID_REQUIRED,
  AUTH_ERRORS.ADMIN_REQUIRED,
  PLAYLIST_ERRORS.FORBIDDEN,
  PLAYLIST_ERRORS.OFFLINE,
  PLAYLIST_ERRORS.EDIT_OFFLINE,
  LIKE_ERRORS.OFFLINE,
] as const;

const NON_RETRYABLE_ERROR_PATTERNS = [
  "jwt",
  "unauthorized",
  "forbidden",
  "permission denied",
  "invalid_grant",
  "invalid login",
  "pgrst116",
  "not found",
] as const;

const NON_RETRYABLE_HTTP_STATUS_REGEX = /\b(401|403|404)\b/;

/**
 * MMKV へ永続化するクエリを SQLite に無い純粋なリモートクエリのみに限定するフィルタ
 */
export function shouldDehydrateQuery(query: Query): boolean {
  if (!defaultShouldDehydrateQuery(query)) {
    return false;
  }

  const { queryKey } = query;
  if (!Array.isArray(queryKey) || queryKey.length === 0) {
    return false;
  }

  if (queryKey.some((segment) => NON_PERSISTABLE_SEGMENTS.has(segment))) {
    return false;
  }

  const rootKey = queryKey[0];
  return typeof rootKey === "string" && PERSISTABLE_QUERY_KEYS.has(rootKey);
}

/**
 * TanStack Query のデフォルトリトライ判定。
 * withSupabaseRetry で上限到達済みのエラー・認証エラー・4xx 等の非リトライ性エラーを除外し、
 * 二重リトライ嵐を防ぐ。
 */
export function shouldRetryQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= MAX_QUERY_RETRIES) {
    return false;
  }

  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (
      typeof status === "number" &&
      status >= 400 &&
      status < 500 &&
      status !== 408 &&
      status !== 429
    ) {
      return false;
    }
  }

  const message = error instanceof Error ? error.message : String(error ?? "");
  if (NON_RETRYABLE_ERROR_MESSAGES.some((known) => message.includes(known))) {
    return false;
  }

  const lowerMessage = message.toLowerCase();
  if (
    NON_RETRYABLE_ERROR_PATTERNS.some((pattern) =>
      lowerMessage.includes(pattern),
    ) ||
    NON_RETRYABLE_HTTP_STATUS_REGEX.test(lowerMessage)
  ) {
    return false;
  }

  return true;
}

/**
 * バックグラウンドでの SQLite 最適化処理（React Compiler 最適化のためコンポーネント外へ分離）
 */
async function runSqliteStorageOptimization(): Promise<void> {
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
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: CACHE_CONFIG.staleTime,
      gcTime: CACHE_CONFIG.gcTime,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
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
        dehydrateOptions: {
          shouldDehydrateQuery,
        },
      }}
      // キャッシュが復元された後の処理（isRestoring をブロックしないよう同期で返す）
      onSuccess={() => {
        if (optimizationTimerRef.current) {
          clearTimeout(optimizationTimerRef.current);
        }

        // バックグラウンドでの SQLite 最適化処理（初期同期と競合しないよう遅延）
        optimizationTimerRef.current = setTimeout(() => {
          optimizationTimerRef.current = null;
          void runSqliteStorageOptimization();
        }, STORAGE_OPTIMIZATION_DELAY_MS);

        // オンラインの場合、一時停止されたミューテーションを非ブロッキングで再開
        if (onlineManager.isOnline()) {
          void queryClient.resumePausedMutations().catch((error) => {
            console.error("[Resume Paused Mutations Failed]:", error);
          });
        }
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
