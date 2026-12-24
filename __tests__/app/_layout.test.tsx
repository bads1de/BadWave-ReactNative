import React from "react";
import { render } from "@testing-library/react-native";
import RootLayout from "@/app/_layout";
import * as Font from "expo-font";
import * as SplashScreen from "expo-splash-screen";

let mockInitializerReady = true;
const mockSyncMount = jest.fn();
const mockAuthMount = jest.fn();

jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock("expo-status-bar", () => ({
  StatusBar: () => null,
}));

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn(),
}));

jest.mock("expo-font", () => ({
  useFonts: jest.fn(() => [true, null]),
}));

jest.mock("expo-router", () => ({
  Stack: () => null,
}));

jest.mock("@/services/PlayerService", () => ({
  registerPlaybackService: jest.fn(),
}));

jest.mock("@/providers/QueryProvider", () => ({
  QueryProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock("@/providers/AuthProvider", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => {
    mockAuthMount();
    return <>{children}</>;
  },
}));

jest.mock("@/providers/AppInitializerProvider", () => ({
  AppInitializerProvider: ({
    children,
    onReady,
  }: {
    children: React.ReactNode;
    onReady?: () => void;
  }) => {
    const React = require("react");
    const { View } = require("react-native");
    React.useEffect(() => {
      if (mockInitializerReady) {
        onReady?.();
      }
    }, [onReady]);
    if (!mockInitializerReady) {
      return React.createElement(View, { testID: "initializer-pending" });
    }
    return React.createElement(
      View,
      { testID: "initializer-ready" },
      children,
    );
  },
}));

jest.mock("@/providers/SyncProvider", () => ({
  SyncProvider: ({ children }: { children: React.ReactNode }) => {
    const React = require("react");
    const { View } = require("react-native");
    mockSyncMount();
    return React.createElement(View, { testID: "sync-provider" }, children);
  },
}));

jest.mock("@/components/modal/AuthModal", () => () => null);
jest.mock("@/components/common/CustomToast", () => ({
  ToastComponent: () => null,
}));
jest.mock("@/components/common/NetworkStatusBar", () => () => null);

jest.mock("@/hooks/stores/useAuthStore", () => ({
  useAuthStore: jest.fn((selector: (s: any) => unknown) =>
    selector({ showAuthModal: false }),
  ),
}));

jest.mock("@/hooks/stores/useNetworkStore", () => ({
  useNetworkStore: jest.fn((selector: (s: any) => unknown) =>
    selector({ _init: jest.fn(() => jest.fn()) }),
  ),
}));

describe("RootLayout", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInitializerReady = true;
    (Font.useFonts as jest.Mock).mockReturnValue([true, null]);
  });

  it("AppInitializerProvider が完了するまで SyncProvider がマウントされず、SplashScreen.hideAsync も呼ばれないこと", () => {
    mockInitializerReady = false;
    const { getByTestId, queryByTestId } = render(<RootLayout />);

    expect(getByTestId("initializer-pending")).toBeTruthy();
    expect(queryByTestId("sync-provider")).toBeNull();
    expect(mockSyncMount).not.toHaveBeenCalled();
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
  });

  it("AppInitializerProvider が完了して children を描画すると SyncProvider がマウントされること", () => {
    mockInitializerReady = true;
    const { getByTestId } = render(<RootLayout />);

    expect(getByTestId("initializer-ready")).toBeTruthy();
    expect(getByTestId("sync-provider")).toBeTruthy();
    expect(mockSyncMount).toHaveBeenCalledTimes(1);
  });

  it("expo-font の useFonts に必要な 5 つのフォントキーが渡され、AppInitializerProvider 完了時に SplashScreen.hideAsync が 1 回呼ばれること", () => {
    render(<RootLayout />);

    expect(Font.useFonts).toHaveBeenCalledWith({
      BodoniModa_400Regular: expect.anything(),
      BodoniModa_700Bold: expect.anything(),
      Jost_400Regular: expect.anything(),
      Jost_600SemiBold: expect.anything(),
      Jost_700Bold: expect.anything(),
    });
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });

  it("AppInitializerProvider 完了前（DB マイグレーション前）は AuthProvider をマウントしない", () => {
    mockInitializerReady = false;
    render(<RootLayout />);

    expect(mockAuthMount).not.toHaveBeenCalled();
  });

  it("onReady が発火しないまま 10 秒経過した場合は安全弁で SplashScreen.hideAsync() を呼ぶ", () => {
    jest.useFakeTimers();
    try {
      mockInitializerReady = false;
      render(<RootLayout />);

      expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

      jest.advanceTimersByTime(10000);
      expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
