import React, { useEffect, useState, useCallback, ReactNode } from "react";
import {
  View,
  Text,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
} from "react-native";
import { useMigrations } from "drizzle-orm/expo-sqlite/migrator";
import { db } from "@/lib/db/client";
import migrations from "@/drizzle/migrations";
import { setupPlayer } from "@/services/PlayerService";

interface AppInitializerProviderProps {
  children: ReactNode;
}

/**
 * アプリケーションの初期化（DBマイグレーションとプレイヤーセットアップ）を管理するプロバイダー
 */
export function AppInitializerProvider({
  children,
}: AppInitializerProviderProps) {
  const [isPlayerReady, setIsPlayerReady] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const { success: isMigrated, error: migrationError } = useMigrations(
    db,
    migrations
  );

  useEffect(() => {
    let cancelled = false;

    // プレイヤーのセットアップ
    const setupPlayerAsync = async () => {
      if (isPlayerReady) return;

      try {
        const isSetup = await setupPlayer();
        if (cancelled) return;

        if (!isSetup) {
          setPlayerError("プレイヤーの初期化に失敗しました");
          return;
        }

        setPlayerError(null);
        setIsPlayerReady(true);
      } catch (error) {
        if (cancelled) return;
        console.error(
          "プレイヤーのセットアップ中にエラーが発生しました:",
          error
        );
        const message =
          error instanceof Error
            ? error.message
            : "プレイヤーの初期化に失敗しました";
        setPlayerError(message);
      }
    };

    setupPlayerAsync();

    return () => {
      cancelled = true;
    };
  }, [isPlayerReady, retryCount]);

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

  // プレイヤー初期化エラー時
  if (playerError) {
    return (
      <View style={styles.container}>
        <Text style={styles.errorText}>Player Error: {playerError}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={handleRetry}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // マイグレーション実行中 または プレイヤー準備中
  if (!isMigrated || !isPlayerReady) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#7C3AED" />
        <Text style={styles.loadingText}>Initializing...</Text>
      </View>
    );
  }

  return <>{children}</>;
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
  retryButton: {
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: "#7C3AED",
    borderRadius: 8,
  },
  retryButtonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
});

