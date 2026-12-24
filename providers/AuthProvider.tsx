/**
 * @file AuthProvider.tsx
 * @description
 * 認証セッションを管理し、アプリケーション全体で認証状態を共有するためのプロバイダーコンポーネントです。
 * Supabaseの認証状態の変更を監視し、セッション情報をアプリケーション全体に提供します。
 */
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  ReactNode,
} from "react";
import { AppState } from "react-native";
import { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { useQueryClient } from "@tanstack/react-query";
import { CACHED_QUERIES, SYNC_STORAGE_KEY } from "@/constants";
import { storage } from "@/lib/storage/mmkv-storage";
import { mmkvPersister } from "@/lib/storage/mmkv-persister";
import { clearUserLocalData } from "@/actions/auth/clearUserLocalData";
import { subscribeAppStateChange } from "@/hooks/common/useAppState";

const USER_QUERY_KEYS = [
  CACHED_QUERIES.playlists,
  CACHED_QUERIES.playlistById,
  CACHED_QUERIES.playlistSongs,
  CACHED_QUERIES.playlistStatus,
  CACHED_QUERIES.likedSongs,
  CACHED_QUERIES.getRecommendations,
  CACHED_QUERIES.topPlayedSongs,
  CACHED_QUERIES.user,
] as const;

interface AuthProviderProps {
  /** 現在の認証セッション */
  session: Session | null;
  /** 認証セッションを更新する関数 */
  setSession: (session: Session | null) => void;
}

const AuthContext = createContext<AuthProviderProps | undefined>(undefined);

/**
 * 2つのセッションが同一ユーザー・同一アクセストークンか判定する
 */
function isSameSession(prev: Session | null, next: Session | null): boolean {
  if (prev === next) return true;
  if (!prev || !next) return false;
  return (
    prev.access_token === next.access_token && prev.user?.id === next.user?.id
  );
}

/**
 * 認証プロバイダーコンポーネント
 * @param {object} props - プロパティ
 * @param {ReactNode} props.children - 子要素
 * @returns {JSX.Element}
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    let isMounted = true;
    let hasReceivedAuthEvent = false;
    let lastUserId: string | null = null;

    supabase.auth
      .getSession()
      .then(({ data: { session: currentSession } }) => {
        if (!isMounted || hasReceivedAuthEvent) return;
        if (currentSession?.user?.id) {
          lastUserId = currentSession.user.id;
        }
        setSession((prev) =>
          isSameSession(prev, currentSession) ? prev : currentSession,
        );
      })
      .catch((error) => {
        console.error("Failed to get auth session:", error);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      hasReceivedAuthEvent = true;
      const nextUserId = newSession?.user?.id ?? null;
      const isAccountSwitch =
        lastUserId !== null && nextUserId !== null && lastUserId !== nextUserId;
      const shouldClearUserData = event === "SIGNED_OUT" || isAccountSwitch;

      setSession((prev) =>
        isSameSession(prev, newSession) ? prev : newSession,
      );

      // サインアウト時および SIGNED_OUT を挟まないアカウント切替時には
      // 前ユーザー固有のローカルDB・同期クールダウン・永続/メモリキャッシュを削除する
      if (shouldClearUserData) {
        storage.delete(SYNC_STORAGE_KEY);
        void Promise.resolve(mmkvPersister.removeClient()).catch(() => {});
        void clearUserLocalData().catch((cleanupError) => {
          console.warn(
            `Failed to clear local user data on ${event}:`,
            cleanupError,
          );
        });
        for (const key of USER_QUERY_KEYS) {
          void queryClient.cancelQueries({ queryKey: [key] });
          queryClient.removeQueries({ queryKey: [key] });
        }
      }

      lastUserId = nextUserId;

      // INITIAL_SESSION は起動時の二重フェッチを防ぐため無効化をスキップし、
      // SIGNED_OUT は上記の removeQueries で削除するため除外する
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_OUT") {
        queryClient.invalidateQueries({ queryKey: [CACHED_QUERIES.user] });
      }

      // ログイン時にはレコメンデーションのキャッシュも無効化
      if (event === "SIGNED_IN") {
        queryClient.invalidateQueries({
          queryKey: [CACHED_QUERIES.getRecommendations],
        });
      }
    });
    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [queryClient]);

  // フォアグラウンド時のみ Supabase のトークン自動リフレッシュタイマーを稼働させる（T3-2）
  useEffect(() => {
    const initialState = AppState.currentState;
    // iOS 起動直後は "unknown" になり得るため、明示的な非アクティブ状態のみ停止する
    if (initialState === "background" || initialState === "inactive") {
      supabase.auth.stopAutoRefresh?.();
    } else {
      supabase.auth.startAutoRefresh?.();
    }

    const unsubscribeAppState = subscribeAppStateChange((nextState) => {
      if (nextState === "active") {
        supabase.auth.startAutoRefresh?.();
      } else {
        supabase.auth.stopAutoRefresh?.();
      }
    });

    return () => {
      unsubscribeAppState();
      supabase.auth.stopAutoRefresh?.();
    };
  }, []);

  const value = useMemo(() => ({ session, setSession }), [session, setSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * 認証コンテキストを使用するためのカスタムフックです。
 * AuthProvider内で使用する必要があります。
 * @returns {AuthProviderProps} 認証セッションとセッション更新関数を含むオブジェクト
 * @throws {Error} AuthProviderの外部で使用された場合
 */
export function useAuth() {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error("useAuth must be used within a AuthProvider");
  }

  return context;
}
