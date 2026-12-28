import React, {
  useEffect,
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  memo,
} from "react";
import { AppState, Platform } from "react-native";
import { focusManager } from "@tanstack/react-query";
import { useAuth } from "@/providers/AuthProvider";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useSyncSongs } from "@/hooks/sync/useSyncSongs";
import { useSyncLikedSongs } from "@/hooks/sync/useSyncLikedSongs";
import { useSyncPlaylists } from "@/hooks/sync/useSyncPlaylists";
import { useSyncTrendSongs } from "@/hooks/sync/useSyncTrendSongs";
import { useSyncRecommendations } from "@/hooks/sync/useSyncRecommendations";
import { useSyncSpotlights } from "@/hooks/sync/useSyncSpotlights";
import { storage } from "@/lib/storage/mmkv-storage";
import {
  STORAGE_OPTIMIZATION_DELAY_MS,
  runSqliteStorageOptimization,
} from "@/lib/db/storageOptimization";
import { SYNC_STORAGE_KEY } from "@/constants";

export const AUTO_SYNC_COOLDOWN_MS = 1000 * 60 * 5; // 5分

/**
 * refetch() は既定で throwOnError=false のため、クエリ失敗時も fulfilled で返る。
 * QueryObserverResult の失敗・skipped を検査し、モック等の undefined は成功扱いにする。
 */
export function didSyncSucceed(result: PromiseSettledResult<unknown>): boolean {
  if (result.status !== "fulfilled") {
    return false;
  }
  const value = result.value as
    | {
        status?: string;
        isSuccess?: boolean;
        isError?: boolean;
        fetchStatus?: string;
        error?: unknown;
        data?: { skipped?: boolean };
      }
    | undefined;
  if (!value || typeof value !== "object") {
    return true;
  }
  if (value.status !== undefined) {
    if (value.status !== "success" || value.isSuccess === false) {
      return false;
    }
  }
  if (value.fetchStatus === "paused" || value.isError || value.error) {
    return false;
  }
  return !value.data?.skipped;
}

/**
 * 保存された最終同期時刻から自動同期クールダウン期間内か判定する。
 * 不正な日時文字列や未来時刻（端末時計の巻き戻し）は安全側で false を返す。
 */
export function isWithinSyncCooldown(
  savedIsoTime: string | undefined,
  nowMs: number = Date.now(),
  cooldownMs: number = AUTO_SYNC_COOLDOWN_MS,
): boolean {
  if (!savedIsoTime) {
    return false;
  }

  const savedMs = Date.parse(savedIsoTime);
  if (Number.isNaN(savedMs)) {
    return false;
  }

  const elapsed = nowMs - savedMs;
  return elapsed >= 0 && elapsed < cooldownMs;
}

interface SyncContextValue {
  isSyncing: boolean;
  lastSyncTime: Date | null;
  triggerSync: () => void;
  syncError: Error | null;
}

const SyncContext = createContext<SyncContextValue | undefined>(undefined);

/**
 * 同期状態を管理するプロバイダー
 * 認証済みユーザーに対して自動的に Supabase -> SQLite の同期を開始
 */
function SyncProviderInner({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const { isOnline } = useNetworkStatus();
  const userId = session?.user?.id;

  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(() => {
    const saved = storage.getString(SYNC_STORAGE_KEY);
    return saved ? new Date(saved) : null;
  });

  // 各同期フック
  const {
    isSyncing: isSyncingSongs,
    syncError: songsError,
    triggerSync: syncSongs,
  } = useSyncSongs();

  const {
    isSyncing: isSyncingLiked,
    syncError: likedError,
    triggerSync: syncLiked,
  } = useSyncLikedSongs(userId);

  const {
    isSyncing: isSyncingPlaylists,
    syncError: playlistsError,
    triggerSync: syncPlaylists,
  } = useSyncPlaylists(userId);

  // ホームセクション用同期
  const {
    isSyncing: isSyncingTrends,
    triggerSync: syncTrends,
    syncError: trendsError,
  } = useSyncTrendSongs();
  const {
    isSyncing: isSyncingRecs,
    triggerSync: syncRecs,
    syncError: recsError,
  } = useSyncRecommendations(userId);
  const {
    isSyncing: isSyncingSpots,
    triggerSync: syncSpots,
    syncError: spotsError,
  } = useSyncSpotlights();

  // エラー集約
  const syncError = (songsError ||
    likedError ||
    playlistsError ||
    trendsError ||
    recsError ||
    spotsError ||
    null) as Error | null;

  // AppStateをReact Queryに連携（バックグラウンド時の無駄なフェッチ・リトライを停止）
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (Platform.OS !== "web") {
        focusManager.setFocused(status === "active");
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  // 全体の同期状態
  const isSyncing =
    isSyncingSongs ||
    isSyncingLiked ||
    isSyncingPlaylists ||
    isSyncingTrends ||
    isSyncingRecs ||
    isSyncingSpots;

  const persistSyncCompletion = useCallback(() => {
    const now = new Date();
    setLastSyncTime(now);
    storage.set(SYNC_STORAGE_KEY, now.toISOString());
  }, []);

  // 初回自動同期のコア完了〜周辺完了まではクールダウン保存を保留する
  const suppressCooldownSaveRef = useRef(false);
  const secondarySyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // 手動同期トリガー
  const triggerSync = useCallback(async () => {
    if (
      !isOnline ||
      !userId ||
      isSyncing ||
      AppState.currentState !== "active"
    ) {
      return;
    }

    // 手動同期は全6系統を一括実行するため、予約済みの周辺同期と重複させない
    if (secondarySyncTimeoutRef.current) {
      clearTimeout(secondarySyncTimeoutRef.current);
      secondarySyncTimeoutRef.current = null;
    }

    // 手動同期は全6系統を一括実行するため、保留中のクールダウン抑止を解除する
    suppressCooldownSaveRef.current = false;
    const startTime = Date.now();

    // 全ての同期を開始（1つの失敗が他に影響しないようPromise.allSettledを使用）
    await Promise.allSettled([
      syncSongs(),
      syncLiked(),
      syncPlaylists(),
      syncTrends(),
      syncRecs(),
      syncSpots(),
    ]);

    // 最低1秒間は同期中を表示し続ける（視覚的フィードバックのため）
    const duration = Date.now() - startTime;
    if (duration < 1000) {
      await new Promise((resolve) => setTimeout(resolve, 1000 - duration));
    }
  }, [
    isOnline,
    userId,
    isSyncing,
    syncSongs,
    syncLiked,
    syncPlaylists,
    syncTrends,
    syncRecs,
    syncSpots,
  ]);

  // 同期ステータスを監視して、同期完了時に更新
  const prevIsSyncing = useRef(isSyncing);

  useEffect(() => {
    if (
      prevIsSyncing.current &&
      !isSyncing &&
      !syncError &&
      userId &&
      !suppressCooldownSaveRef.current
    ) {
      persistSyncCompletion();
    }
    prevIsSyncing.current = isSyncing;
  }, [isSyncing, syncError, userId, persistSyncCompletion]);

  // 初回マウント時に同期を開始（オンライン & 認証済みの場合）
  useEffect(() => {
    let cancelled = false;

    // 初回同期用の関数。優先度をつけて段階的に同期を行う。
    // ※ manual_sync（ユーザーが手動で更新引っ張る場合）は今まで通り triggerSync() で一括ですが、
    // ここでは初期バックグラウンド同期を制御します。
    const runInitialSync = async () => {
      if (cancelled || !isOnline || !userId || AppState.currentState !== "active") {
        return;
      }

      // 自動同期のみクールダウン判定を行う（手動 triggerSync() は強制実行を維持）。
      // lastSyncTime state を依存配列に入れると完了時に effect が再実行されるため MMKV を直接参照する。
      if (isWithinSyncCooldown(storage.getString(SYNC_STORAGE_KEY))) {
        return;
      }

      // コア完了〜周辺完了の途中で中断された場合にクールダウンが保存されないよう抑止する
      suppressCooldownSaveRef.current = true;

      // コアデータ (ユーザーのライブラリ) は即座に同期を開始
      const coreSyncs = [syncSongs(), syncLiked(), syncPlaylists()];
      const coreResults = await Promise.allSettled(coreSyncs);

      if (cancelled || !isOnline || !userId || AppState.currentState !== "active") {
        suppressCooldownSaveRef.current = false;
        return;
      }

      // 初期描画が落ち着くまで少し時間をおく (例: 3秒)
      secondarySyncTimeoutRef.current = setTimeout(async () => {
        secondarySyncTimeoutRef.current = null;
        // キャンセル・オフライン・未ログイン・バックグラウンド時は処理を中断
        if (
          cancelled ||
          !isOnline ||
          !userId ||
          AppState.currentState !== "active"
        ) {
          suppressCooldownSaveRef.current = false;
          return;
        }
        // 周辺データ (トレンド、おすすめ、スポットライト) の同期を開始
        const secondarySyncs = [syncTrends(), syncRecs(), syncSpots()];
        const secondaryResults = await Promise.allSettled(secondarySyncs);
        suppressCooldownSaveRef.current = false;

        if (cancelled || !isOnline || !userId) {
          return;
        }
        const allSucceeded = [...coreResults, ...secondaryResults].every(
          didSyncSucceed,
        );
        if (allSucceeded) {
          persistSyncCompletion();
        }
      }, 3000);
    };

    if (isOnline && userId) {
      runInitialSync();
    }

    return () => {
      cancelled = true;
      suppressCooldownSaveRef.current = false;
      if (secondarySyncTimeoutRef.current) {
        clearTimeout(secondarySyncTimeoutRef.current);
        secondarySyncTimeoutRef.current = null;
      }
    };
  }, [
    isOnline,
    userId,
    syncSongs,
    syncLiked,
    syncPlaylists,
    syncTrends,
    syncRecs,
    syncSpots,
    persistSyncCompletion,
  ]);

  // マイグレーション完了後かつ同期アイドル時のみ SQLite 最適化を1回実行する
  const storageOptimizedRef = useRef(false);
  useEffect(() => {
    if (isSyncing || storageOptimizedRef.current) {
      return;
    }

    const timerId = setTimeout(() => {
      storageOptimizedRef.current = true;
      void runSqliteStorageOptimization();
    }, STORAGE_OPTIMIZATION_DELAY_MS);

    return () => {
      clearTimeout(timerId);
    };
  }, [isSyncing]);

  const value: SyncContextValue = React.useMemo(() => ({
    isSyncing,
    lastSyncTime,
    triggerSync,
    syncError,
  }), [isSyncing, lastSyncTime, triggerSync, syncError]);

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export const SyncProvider = memo(SyncProviderInner);

/**
 * 同期状態を取得するフック
 */
export function useSync() {
  const context = useContext(SyncContext);
  if (context === undefined) {
    throw new Error("useSync must be used within a SyncProvider");
  }
  return context;
}

export default SyncProvider;
