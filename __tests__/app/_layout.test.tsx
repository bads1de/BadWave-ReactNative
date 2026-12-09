import React from "react";
import { render } from "@testing-library/react-native";
import RootLayout from "@/app/_layout";
import * as Font from "expo-font";
import * as SplashScreen from "expo-splash-screen";

let mockInitializerReady = true;
const mockSyncMount = jest.fn();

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
  AuthProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock("@/providers/AppInitializerProvider", () => ({
  AppInitializerProvider: ({ children }: { children: React.ReactNode }) => {
    const React = require("react");
    const { View } = require("react-native");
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

  it("AppInitializerProvider が完了するまで SyncProvider がマウントされないこと（外側配置の検証）", () => {
    mockInitializerReady = false;
    const { getByTestId, queryByTestId } = render(<RootLayout />);

    expect(getByTestId("initializer-pending")).toBeTruthy();
    expect(queryByTestId("sync-provider")).toBeNull();
    expect(mockSyncMount).not.toHaveBeenCalled();
  });

  it("AppInitializerProvider が完了して children を描画すると SyncProvider がマウントされること", () => {
    mockInitializerReady = true;
    const { getByTestId } = render(<RootLayout />);

    expect(getByTestId("initializer-ready")).toBeTruthy();
    expect(getByTestId("sync-provider")).toBeTruthy();
    expect(mockSyncMount).toHaveBeenCalledTimes(1);
  });

  it("expo-font の useFonts に必要な 5 つのフォントキーが渡され、ロード完了時に SplashScreen.hideAsync が呼ばれること", () => {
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
});
