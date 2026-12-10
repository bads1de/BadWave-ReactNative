import React from "react";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import TrendBoard from "@/components/board/TrendBoard";

jest.mock("react-native-reanimated", () => {
  const Reanimated = require("react-native-reanimated/mock");
  return Reanimated;
});
jest.mock("expo-image", () => ({ ImageBackground: "ImageBackground" }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: "LinearGradient" }));
jest.mock("expo-blur", () => ({ BlurView: "BlurView" }));
jest.mock("@/components/common/CustomButton", () => {
  const React = require("react");
  const { TouchableOpacity, Text } = require("react-native");

  return {
    __esModule: true,
    default: ({ label, onPress }: any) => (
      <TouchableOpacity onPress={onPress}>
        <Text>{label}</Text>
      </TouchableOpacity>
    ),
  };
});
jest.mock("@/components/common/Loading", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/common/Error", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/hooks/data/useGetLocalTrendSongs", () => ({
  useGetLocalTrendSongs: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));
jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  usePlayControls: jest.fn(() => ({ togglePlayPause: jest.fn() })),
}));
jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(() => ({ isOnline: true })),
}));
jest.mock("@/hooks/downloads/useDownloadedSongs", () => ({
  useDownloadedSongs: jest.fn(() => ({ songs: [] })),
}));
const mockSyncPeriodTrends = jest.fn().mockResolvedValue(undefined);
jest.mock("@/hooks/sync/useSyncTrendSongs", () => ({
  useSyncTrendSongs: jest.fn(() => ({
    triggerSync: mockSyncPeriodTrends,
    isSyncing: false,
  })),
}));
jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector: any) =>
    selector({
      colors: { primary: "#D4AF37", activeTab: "#2A2A2A" },
    }),
  ),
}));

const { useGetLocalTrendSongs } = require("@/hooks/data/useGetLocalTrendSongs");

describe("TrendBoard", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  });

  const wrapper = ({ children }: any) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  it("renders without crashing", () => {
    const { UNSAFE_root } = render(<TrendBoard />, { wrapper });
    expect(UNSAFE_root).toBeTruthy();
  });

  it("shows the period selector even when trend data is empty", () => {
    useGetLocalTrendSongs.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });

    const { getByText } = render(<TrendBoard />, { wrapper });

    expect(getByText("トレンドデータがありません")).toBeTruthy();
    expect(getByText("All")).toBeTruthy();
    expect(getByText("Month")).toBeTruthy();
    expect(getByText("Week")).toBeTruthy();
    expect(getByText("Day")).toBeTruthy();
  });

  it("曲データがある場合、ImageBackground に recyclingKey={String(song.id)} が渡されること", () => {
    useGetLocalTrendSongs.mockReturnValue({
      data: [
        {
          id: "trend-1",
          user_id: "u1",
          title: "Trend Song 1",
          author: "Trend Artist",
          image_path: "https://example.com/trend1.jpg",
          song_path: "https://example.com/trend1.mp3",
          count: "100",
          like_count: "10",
          created_at: "2024-01-01",
        },
      ],
      isLoading: false,
      error: null,
    });

    const { UNSAFE_getByType } = render(<TrendBoard />, { wrapper });
    const imageBg = UNSAFE_getByType("ImageBackground" as any);
    expect(imageBg.props.recyclingKey).toBe("trend-1");
  });

  it("期間を Week に切り替えてローカルキャッシュが空ならオンデマンド同期を1回呼ぶ", async () => {
    mockSyncPeriodTrends.mockClear();
    useGetLocalTrendSongs.mockReturnValue({
      data: [],
      isLoading: false,
      error: null,
    });

    const { getByText, rerender } = render(<TrendBoard />, { wrapper });

    expect(mockSyncPeriodTrends).not.toHaveBeenCalled();

    fireEvent.press(getByText("Week"));

    await waitFor(() => {
      expect(mockSyncPeriodTrends).toHaveBeenCalledTimes(1);
    });

    rerender(<TrendBoard />);
    expect(mockSyncPeriodTrends).toHaveBeenCalledTimes(1);
  });
});
