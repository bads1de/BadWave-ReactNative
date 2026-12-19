import React from "react";
import { render } from "@testing-library/react-native";
import { withTiming } from "react-native-reanimated";
import { NetworkStatusBar } from "@/components/common/NetworkStatusBar";
import { ANIMATION_DURATION } from "@/constants";

const mockUseNetworkStatus = jest.fn(() => ({
  isOnline: true,
}));

const mockUseSync = jest.fn(() => ({
  isSyncing: false,
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: () => mockUseNetworkStatus(),
}));

jest.mock("@/providers/SyncProvider", () => ({
  useSync: () => mockUseSync(),
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: ({ name, size, color }: any) => null,
}));

describe("NetworkStatusBar", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNetworkStatus.mockReturnValue({ isOnline: true });
    mockUseSync.mockReturnValue({ isSyncing: false });
  });

  it("should not render when online and not syncing", () => {
    const { queryByText } = render(<NetworkStatusBar />);
    expect(queryByText("オフラインです")).toBeNull();
    expect(queryByText("同期中...")).toBeNull();
  });

  it("should render offline message and animate slide-in on initial offline mount", () => {
    mockUseNetworkStatus.mockReturnValue({ isOnline: false });

    const { getByText } = render(<NetworkStatusBar />);
    expect(getByText("オフラインです")).toBeTruthy();
    expect(withTiming).toHaveBeenCalledWith(0, {
      duration: ANIMATION_DURATION.normal,
    });
  });

  it("should render syncing message when online and syncing", () => {
    mockUseNetworkStatus.mockReturnValue({ isOnline: true });
    mockUseSync.mockReturnValue({ isSyncing: true });

    const { getByText, queryByText } = render(<NetworkStatusBar />);
    expect(queryByText("オフラインです")).toBeNull();
    expect(getByText("同期中...")).toBeTruthy();
    expect(withTiming).toHaveBeenCalledWith(0, {
      duration: ANIMATION_DURATION.normal,
    });
  });

  it("should animate slide-in and slide-out when network status toggles", () => {
    const { rerender, queryByText, getByText } = render(<NetworkStatusBar />);
    expect(queryByText("オフラインです")).toBeNull();
    expect(withTiming).toHaveBeenLastCalledWith(-50, {
      duration: ANIMATION_DURATION.normal,
    });

    mockUseNetworkStatus.mockReturnValue({ isOnline: false });
    rerender(<NetworkStatusBar />);
    expect(getByText("オフラインです")).toBeTruthy();
    expect(withTiming).toHaveBeenLastCalledWith(0, {
      duration: ANIMATION_DURATION.normal,
    });

    mockUseNetworkStatus.mockReturnValue({ isOnline: true });
    rerender(<NetworkStatusBar />);
    expect(queryByText("オフラインです")).toBeNull();
    expect(withTiming).toHaveBeenLastCalledWith(-50, {
      duration: ANIMATION_DURATION.normal,
    });
  });
});
