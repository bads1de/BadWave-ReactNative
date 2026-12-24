import AuthModal from "@/components/modal/AuthModal";
import { ToastComponent } from "@/components/common/CustomToast";
import NetworkStatusBar from "@/components/common/NetworkStatusBar";
import { registerPlaybackService } from "@/services/PlayerService";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AppInitializerProvider } from "@/providers/AppInitializerProvider";
import { QueryProvider } from "@/providers/QueryProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import { SyncProvider } from "@/providers/SyncProvider";
import { useAuthStore } from "@/hooks/stores/useAuthStore";
import { Stack } from "expo-router";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef } from "react";
import { useNetworkStore } from "@/hooks/stores/useNetworkStore";
import { useFonts } from "expo-font";
import { BodoniModa_400Regular } from "@expo-google-fonts/bodoni-moda/400Regular";
import { BodoniModa_700Bold } from "@expo-google-fonts/bodoni-moda/700Bold";
import { Jost_400Regular } from "@expo-google-fonts/jost/400Regular";
import { Jost_600SemiBold } from "@expo-google-fonts/jost/600SemiBold";
import { Jost_700Bold } from "@expo-google-fonts/jost/700Bold";
import { COLORS } from "@/constants/theme";

// スプラッシュ画面を維持
void Promise.resolve(SplashScreen.preventAutoHideAsync()).catch(() => {});

const SPLASH_FALLBACK_TIMEOUT_MS = 10_000;

// TrackPlayerのサービス登録用グローバル変数
declare global {
  // eslint-disable-next-line no-var -- declare global でのグローバル変数宣言には var が必須（globalThis への公開に必要）
  var __TRACK_PLAYER_SERVICE_REGISTERED__: boolean | undefined;
}

// TrackPlayerのサービス登録（イベントリスナー・バックグラウンドハンドラ）
// 二重登録を防ぐため、モジュール初期化時に一度だけ実行する
if (!global.__TRACK_PLAYER_SERVICE_REGISTERED__) {
  registerPlaybackService();
  global.__TRACK_PLAYER_SERVICE_REGISTERED__ = true;
}

/**
 * @file _layout.tsx
 * @description アプリケーションのルートレイアウトコンポーネントです。
 */
export default function RootLayout() {
  const showAuthModal = useAuthStore((state) => state.showAuthModal);
  const splashHiddenRef = useRef(false);

  const [loaded, error] = useFonts({
    BodoniModa_400Regular,
    BodoniModa_700Bold,
    Jost_400Regular,
    Jost_600SemiBold,
    Jost_700Bold,
  });

  const initNetwork = useNetworkStore((state) => state._init);

  useEffect(() => {
    const unsubscribe = initNetwork();
    return () => unsubscribe();
  }, [initNetwork]);

  // フォント読込完了後にマウントされる AppInitializerProvider の DB マイグレーション完了と協調して SplashScreen を解除
  const handleAppReady = useCallback(() => {
    if (splashHiddenRef.current) return;
    splashHiddenRef.current = true;
    void Promise.resolve(SplashScreen.hideAsync()).catch(() => {});
  }, []);

  // useFonts / useMigrations が万一ハングしてもスプラッシュが永久に消えないのを防ぐ安全弁
  useEffect(() => {
    const timer = setTimeout(() => {
      handleAppReady();
    }, SPLASH_FALLBACK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [handleAppReady]);

  if (!loaded && !error) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryProvider>
        <AppInitializerProvider onReady={handleAppReady}>
          <AuthProvider>
            <SyncProvider>
              <View style={{ flex: 1, backgroundColor: COLORS.background }}>
                <StatusBar style="light" />
                <NetworkStatusBar />
                {showAuthModal && <AuthModal />}
                <Stack screenOptions={{ headerShown: false }} />
                <ToastComponent />
              </View>
            </SyncProvider>
          </AuthProvider>
        </AppInitializerProvider>
      </QueryProvider>
    </GestureHandlerRootView>
  );
}
