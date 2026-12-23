import React from "react";
import { render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TrackPlayer from "@rntp/player";
import SpotlightsScreen from "@/app/(tabs)/spotlights";
import { useGetLocalSpotlights } from "@/hooks/data/useGetLocalSpotlights";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";

const mockSetShowHeader = jest.fn();
const mockSetIsMiniPlayerVisible = jest.fn();
const mockSetVisibleIndex = jest.fn();
let capturedFocusEffectCallback: (() => void | (() => void)) | null = null;

// Mock dependencies
jest.mock("@/hooks/data/useGetLocalSpotlights", () => ({
  useGetLocalSpotlights: jest.fn(),
}));
jest.mock("@/components/spotlights/SpotlightList", () => {
  const { View } = require("react-native");
  return () => <View testID="spotlights-list" />;
});
jest.mock("@/components/common/Loading", () => {
  const { Text } = require("react-native");
  return () => <Text>Loading...</Text>;
});
jest.mock("@/components/common/Error", () => {
  const { Text } = require("react-native");
  // @ts-ignore
  return ({ message }) => <Text>Error: {message}</Text>;
});
jest.mock("@/hooks/stores/useHeaderStore", () => ({
  useHeaderStore: jest.fn((selector?: any) =>
    selector
      ? selector({ setShowHeader: mockSetShowHeader })
      : mockSetShowHeader,
  ),
}));
jest.mock("@/hooks/stores/usePlayerStore", () => ({
  usePlayerStore: jest.fn((selector?: any) =>
    selector
      ? selector({ setIsMiniPlayerVisible: mockSetIsMiniPlayerVisible })
      : mockSetIsMiniPlayerVisible,
  ),
}));
jest.mock("@/hooks/stores/useSpotlightStore", () => ({
  useSpotlightStore: jest.fn((selector?: any) =>
    selector
      ? selector({ visibleIndex: 0, setVisibleIndex: mockSetVisibleIndex })
      : { visibleIndex: 0, setVisibleIndex: mockSetVisibleIndex },
  ),
}));
jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(() => ({ isOnline: true })),
}));
jest.mock("expo-router", () => ({
  useFocusEffect: jest.fn((cb: () => void | (() => void)) => {
    capturedFocusEffectCallback = cb;
    const React = require("react");
    React.useEffect(() => cb(), [cb]);
  }),
}));
// SDK 56 以降、useIsFocused は expo-router/react-navigation 経由で参照する
jest.mock("expo-router/react-navigation", () => ({
  ...jest.requireActual("expo-router/react-navigation"),
  useIsFocused: jest.fn(() => true),
}));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
    },
  },
});

// @ts-ignore
const wrapper = ({ children }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

describe("SpotlightsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    queryClient.clear();
    capturedFocusEffectCallback = null;
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: true });
    (useGetLocalSpotlights as jest.Mock).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });
  });

  it("renders Loading component when data is loading", () => {
    (useGetLocalSpotlights as jest.Mock).mockReturnValue({
      data: [],
      isLoading: true,
      error: null,
    });

    render(<SpotlightsScreen />, { wrapper });

    expect(screen.getByText("Loading...")).toBeTruthy();
  });

  it("renders Error component when there is an error", async () => {
    const errorMessage = "Failed to fetch spotlights";
    (useGetLocalSpotlights as jest.Mock).mockReturnValue({
      data: [],
      isLoading: false,
      error: new Error(errorMessage),
    });

    render(<SpotlightsScreen />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText(`Error: ${errorMessage}`)).toBeTruthy();
    });
  });

  it("renders SpotlightList when data is fetched successfully", async () => {
    const mockData = [{ id: "1", title: "Spotlight 1" }];
    (useGetLocalSpotlights as jest.Mock).mockReturnValue({
      data: mockData,
      isLoading: false,
      error: null,
    });

    render(<SpotlightsScreen />, { wrapper });

    await waitFor(() => {
      expect(screen.getByTestId("spotlights-list")).toBeTruthy();
    });
  });

  it("renders offline message when offline", async () => {
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: false });
    (useGetLocalSpotlights as jest.Mock).mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });

    render(<SpotlightsScreen />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText("You are offline")).toBeTruthy();
    });
  });

  it("useFocusEffect でフォーカス時にヘッダー/ミニプレイヤー非表示＆TrackPlayer.pause()、離脱時に復帰＆visibleIndex リセットする", () => {
    const { unmount } = render(<SpotlightsScreen />, { wrapper });

    expect(capturedFocusEffectCallback).toBeInstanceOf(Function);
    expect(mockSetShowHeader).toHaveBeenCalledWith(false);
    expect(mockSetIsMiniPlayerVisible).toHaveBeenCalledWith(false);
    expect(TrackPlayer.pause).toHaveBeenCalledTimes(1);

    unmount();

    expect(mockSetShowHeader).toHaveBeenLastCalledWith(true);
    expect(mockSetIsMiniPlayerVisible).toHaveBeenLastCalledWith(true);
    expect(mockSetVisibleIndex).toHaveBeenCalledWith(0);
  });

  it("TrackPlayer.pause() が例外を投げてもクラッシュしない", () => {
    (TrackPlayer.pause as jest.Mock).mockImplementationOnce(() => {
      throw new Error("Player not ready");
    });

    expect(() => render(<SpotlightsScreen />, { wrapper })).not.toThrow();
    expect(mockSetShowHeader).toHaveBeenCalledWith(false);
    expect(mockSetIsMiniPlayerVisible).toHaveBeenCalledWith(false);
  });
});
