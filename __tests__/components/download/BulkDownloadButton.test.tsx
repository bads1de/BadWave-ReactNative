import React from "react";
import { render, fireEvent, act } from "@testing-library/react-native";
import { BulkDownloadButton } from "@/components/download/BulkDownloadButton";
import { useBulkDownload } from "@/hooks/downloads/useBulkDownload";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { Alert } from "react-native";

// Mock dependencies
jest.mock("@/hooks/downloads/useBulkDownload", () => ({
  useBulkDownload: jest.fn(),
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(),
}));

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn(() => ({
    colors: {
      primary: "#FF0000",
      text: "#FFFFFF",
    },
  })),
}));

jest.mock("lucide-react-native", () => ({
  CloudDownload: "CloudDownload",
  Trash2: "Trash2",
}));

jest.mock("expo-blur", () => ({
  BlurView: "BlurView",
}));

// mock modal
const mockBulkDownloadModal = jest.fn();
jest.mock("@/components/download/BulkDownloadModal", () => ({
  BulkDownloadModal: (props: any) => {
    mockBulkDownloadModal(props);
    return null;
  },
}));

describe("BulkDownloadButton", () => {
  const mockSongs = [{ id: "1", title: "Song 1" } as any];

  beforeEach(() => {
    jest.clearAllMocks();
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: true });
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "none",
      downloadedCount: 0,
      totalCount: 1,
      isDownloading: false,
      progress: { current: 0, total: 1 },
      error: null,
      startDownload: jest.fn(),
      startDelete: jest.fn(),
      cancel: jest.fn(),
    });
  });

  it("renders 'Download All' when status is none", () => {
    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    expect(getByText(/Download All \(1\)/)).toBeTruthy();
  });

  it("renders 'Download Rest' when status is partial", () => {
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "partial",
      downloadedCount: 1,
      totalCount: 3,
      isDownloading: false,
      progress: { current: 1, total: 3 },
      error: null,
      startDownload: jest.fn(),
      startDelete: jest.fn(),
      cancel: jest.fn(),
    });

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    expect(getByText(/Download Rest \(2\)/)).toBeTruthy();
  });

  it("renders 'Delete All Downloads' when status is all", () => {
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "all",
      downloadedCount: 1,
      totalCount: 1,
      isDownloading: false,
      progress: { current: 1, total: 1 },
      error: null,
      startDownload: jest.fn(),
      startDelete: jest.fn(),
      cancel: jest.fn(),
    });

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    expect(getByText("Delete All Downloads")).toBeTruthy();
  });

  it("calls startDownload when download button is pressed", () => {
    const startDownload = jest.fn();
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "none",
      downloadedCount: 0,
      totalCount: 1,
      isDownloading: false,
      progress: { current: 0, total: 1 },
      error: null,
      startDownload,
      startDelete: jest.fn(),
      cancel: jest.fn(),
    });

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    fireEvent.press(getByText(/Download All/));

    expect(startDownload).toHaveBeenCalled();
  });

  it("shows offline alert when offline and download pressed", () => {
    (useNetworkStatus as jest.Mock).mockReturnValue({ isOnline: false });
    const spyAlert = jest.spyOn(Alert, "alert");

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    fireEvent.press(getByText(/Download All/));

    expect(spyAlert).toHaveBeenCalledWith("オフライン", expect.any(String));
  });

  it("初期状態では BulkDownloadModal をマウントせず、開始時のみ遅延マウントし、閉じるとアンマウントする", () => {
    const cancel = jest.fn();
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "none",
      downloadedCount: 0,
      totalCount: 1,
      isDownloading: false,
      progress: { current: 0, total: 1 },
      error: null,
      startDownload: jest.fn(),
      startDelete: jest.fn(),
      cancel,
    });

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    expect(mockBulkDownloadModal).not.toHaveBeenCalled();

    fireEvent.press(getByText(/Download All/));
    expect(mockBulkDownloadModal).toHaveBeenCalledTimes(1);
    expect(mockBulkDownloadModal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        visible: true,
        mode: "download",
      }),
    );

    const lastProps = mockBulkDownloadModal.mock.calls[0][0];
    mockBulkDownloadModal.mockClear();

    // モーダルを閉じるとアンマウントされるため再描画されない
    act(() => {
      lastProps.onClose();
    });
    expect(mockBulkDownloadModal).not.toHaveBeenCalled();
  });

  it("削除確認で削除を選択したときのみ BulkDownloadModal を mode='delete' でマウントする", () => {
    const startDelete = jest.fn();
    const spyAlert = jest.spyOn(Alert, "alert");
    (useBulkDownload as jest.Mock).mockReturnValue({
      status: "all",
      downloadedCount: 1,
      totalCount: 1,
      isDownloading: false,
      progress: { current: 1, total: 1 },
      error: null,
      startDownload: jest.fn(),
      startDelete,
      cancel: jest.fn(),
    });

    const { getByText } = render(<BulkDownloadButton songs={mockSongs} />);
    expect(mockBulkDownloadModal).not.toHaveBeenCalled();

    fireEvent.press(getByText("Delete All Downloads"));
    expect(mockBulkDownloadModal).not.toHaveBeenCalled();

    const alertButtons = spyAlert.mock.calls[0][2];
    const deleteButton = alertButtons?.find((btn) => btn.text === "削除");
    act(() => {
      deleteButton?.onPress?.();
    });

    expect(startDelete).toHaveBeenCalledTimes(1);
    expect(mockBulkDownloadModal).toHaveBeenCalledWith(
      expect.objectContaining({
        visible: true,
        mode: "delete",
      }),
    );
  });
});
