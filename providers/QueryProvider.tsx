import React, { ReactNode } from "react";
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
export {
  SQLITE_VACUUM_STORAGE_KEY,
  SQLITE_VACUUM_INTERVAL_MS,
  STORAGE_OPTIMIZATION_DELAY_MS,
  runSqliteStorageOptimization,
} from "@/lib/db/storageOptimization";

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
