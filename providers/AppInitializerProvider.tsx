import React, {
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useRef,
  ReactNode,
} from "react";
import {
  View,
  Text,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
} from "react-native";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { db, expoDb } from "@/lib/db/client";
import migrations from "@/drizzle/migrations";
import {
  ensurePlayerSetup,
  subscribePlayerSetupSuccess,
} from "@/services/PlayerService";
import { getOfflineStorageService } from "@/hooks/audio/TrackPlayer/utils";

export const ORPHAN_CLEANUP_DELAY_MS = 3000;

interface AppInitializerProviderProps {
  children: ReactNode;
  /** DB マイグレーション完了（またはエラー確定）時に一度だけ呼ばれるコールバック（SplashScreen 連携用） */
  onReady?: () => void;
}

/**
 * アプリケーションの初期化（DBマイグレーションとプレイヤーセットアップ）を管理するプロバイダー
 * - UI 描画ゲートは DB マイグレーション完了（isMigrated）のみとする
 * - プレイヤー初期化はバックグラウンドで並列実行し、初回再生時は ensurePlayerSetup() で待機する
 */
export function AppInitializerProvider({
  children,
  onReady,
}: AppInitializerProviderProps) {
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const onReadyCalledRef = useRef(false);
  const foreignKeysResetRef = useRef(false);
  const { success: isMigrated, error: migrationError } = useMigrations(
    db,
    migrations,
  );

  // マイグレーション 0002 等が PRAGMA foreign_keys=ON を残すケースに備え、
  // 子ツリーの SyncProvider（並列同期）が走る前に確実に OFF へ戻す
  useLayoutEffect(() => {
    if (!isMigrated || foreignKeysResetRef.current) return;
    foreignKeysResetRef.current = true;
    if (typeof expoDb?.execSync === "function") {
      try {
        expoDb.execSync("PRAGMA foreign_keys = OFF;");
      } catch (error) {
        console.warn("Failed to reset SQLite foreign_keys PRAGMA:", error);
      }
    }
  }, [isMigrated]);

  // DB マイグレーションの成否が確定したタイミングで SplashScreen 解除コールバックを発火
  useEffect(() => {
    if ((isMigrated || migrationError) && !onReadyCalledRef.current) {
      onReadyCalledRef.current = true;
      onReady?.();
    }
  }, [isMigrated, migrationError, onReady]);

  // 曲タップ経由など外部からの ensurePlayerSetup() 成功時にもエラーバナーを自動解除する
  useEffect(() => {
    if (typeof subscribePlayerSetupSuccess !== "function") return;
    return subscribePlayerSetupSuccess(() => {
      setPlayerError(null);
    });
  }, []);

  // 起動後、UI 操作と競合しないよう遅延して孤立ファイル・.tmp を回収する
  useEffect(() => {
    if (!isMigrated) return;

    const timerId = setTimeout(() => {
      void getOfflineStorageService()
        .cleanupOrphanedFiles()
        .catch((error) => {
          console.warn("Failed to cleanup orphaned files on startup:", error);
        });
    }, ORPHAN_CLEANUP_DELAY_MS);

    return () => {
      clearTimeout(timerId);
    };
  }, [isMigrated]);

  // プレイヤーのセットアップは UI をブロックせずバックグラウンドで並列実行
  useEffect(() => {
    let cancelled = false;

    const setupPlayerAsync = async () => {
      try {
        const isSetup = await ensurePlayerSetup();
        if (cancelled) return;

        if (!isSetup) {
          setPlayerError("プレイヤーの初期化に失敗しました");
          return;
        }

        setPlayerError(null);
      } catch (error) {
        if (cancelled) return;
        console.error(
          "プレイヤーのセットアップ中にエラーが発生しました:",
          error,
        );
        const message =
          error instanceof Error
            ? error.message
            : "プレイヤーの初期化に失敗しました";
        setPlayerError(message);
      }
    };

    void setupPlayerAsync();

    return () => {
      cancelled = true;
    };
  }, [retryCount]);

  const handleRetry = useCallback(() => {
    setPlayerError(null);
    setRetryCount((prev) => prev + 1);
  }, []);

  // マイグレーションエラー時
  if (migrationError) {
    return (
      <View style={styles.container}>
        <Text style={styles.errorText}>
          Database Error: {migrationError.message}
        </Text>
      </View>
    );
  }

  // マイグレーション実行中（SplashScreen が前面を維持する間のフォールバック）
  if (!isMigrated) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#7C3AED" />
        <Text style={styles.loadingText}>Initializing...</Text>
      </View>
    );
  }

  return (
    <>
      {children}
      {playerError && (
        <View style={styles.playerErrorBanner}>
          <Text style={styles.playerErrorText}>
            Player Error: {playerError}
          </Text>
          <TouchableOpacity style={styles.retryButton} onPress={handleRetry}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
    justifyContent: "center",
    alignItems: "center",
  },
  errorText: {
    color: "#ff4444",
    fontSize: 16,
    textAlign: "center",
    padding: 20,
  },
  loadingText: {
    color: "#fff",
    marginTop: 16,
  },
  playerErrorBanner: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
    backgroundColor: "#1F1F23",
    borderWidth: 1,
    borderColor: "#ff4444",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 1000,
  },
  playerErrorText: {
    color: "#ff6666",
    fontSize: 13,
    flex: 1,
    marginRight: 12,
  },
  retryButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "#7C3AED",
    borderRadius: 8,
  },
  retryButtonText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "600",
  },
});

