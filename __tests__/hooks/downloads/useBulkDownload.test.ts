import { renderHook, act, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import {
  useBulkDownload,
  BULK_DOWNLOAD_CONCURRENCY,
} from "@/hooks/downloads/useBulkDownload";
import { getOfflineStorageService } from "@/hooks/audio/TrackPlayer/utils";
import { CACHED_QUERIES } from "@/constants";
import Song from "@/types";

jest.mock("@/hooks/audio/TrackPlayer/utils", () => ({
  getOfflineStorageService: jest.fn(),
}));

const mockGetOfflineStorageService = getOfflineStorageService as jest.Mock;

const createMockSong = (id: string, title: string): Song => ({
  id,
  user_id: "user1",
  title,
  author: "Test Artist",
  image_path: `https://example.com/${id}.jpg`,
  song_path: `https://example.com/${id}.mp3`,
  count: "10",
  like_count: "5",
  created_at: "2024-01-01",
});

const mockSongs: Song[] = [
  createMockSong("song1", "Song 1"),
  createMockSong("song2", "Song 2"),
  createMockSong("song3", "Song 3"),
];

const createWrapperWithClient = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);

  return { wrapper, queryClient };
};

describe("useBulkDownload", () => {
  let mockOfflineService: {
    getDownloadedSongs: jest.Mock;
    getSongPathsBatch: jest.Mock;
    downloadSong: jest.Mock;
    deleteSong: jest.Mock;
    deleteSongsBatch: jest.Mock;
    cleanupOrphanedFiles: jest.Mock;
  };

  const setDownloadedSongs = (downloadedIds: string[]) => {
    mockOfflineService.getDownloadedSongs.mockResolvedValue(
      mockSongs.filter((s) => downloadedIds.includes(s.id)),
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();

    mockOfflineService = {
      getDownloadedSongs: jest.fn().mockResolvedValue([]),
      getSongPathsBatch: jest.fn().mockResolvedValue(new Map()),
      downloadSong: jest.fn().mockResolvedValue({ success: true }),
      deleteSong: jest.fn().mockResolvedValue({ success: true }),
      deleteSongsBatch: jest
        .fn()
        .mockImplementation(async (ids: string[], opts?: any) => {
          opts?.onProgress?.(ids.length, ids.length);
          return { success: true, deletedCount: ids.length, failedCount: 0 };
        }),
      cleanupOrphanedFiles: jest.fn().mockResolvedValue({ deletedCount: 0 }),
    };

    mockGetOfflineStorageService.mockReturnValue(mockOfflineService);
  });

  describe("初期状態と useDownloadedSongs からの状態統合", () => {
    it("初期状態では isDownloading が false、progress は 0/0、error は null", () => {
      const { wrapper } = createWrapperWithClient();
      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      expect(result.current.isDownloading).toBe(false);
      expect(result.current.progress).toEqual({ current: 0, total: 0 });
      expect(result.current.error).toBeNull();
    });

    it("getSongPathsBatch を使わず useDownloadedSongs キャッシュから status / downloadedCount を算出する", async () => {
      setDownloadedSongs(["song1", "song2"]);
      const { wrapper } = createWrapperWithClient();

      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.status).toBe("partial");
        expect(result.current.downloadedCount).toBe(2);
        expect(result.current.totalCount).toBe(3);
      });
      expect(mockOfflineService.getSongPathsBatch).not.toHaveBeenCalled();
    });

    it("全曲ダウンロード済みの場合 status が 'all'、未ダウンロードなら 'none' になる", async () => {
      setDownloadedSongs(["song1", "song2", "song3"]);
      const { wrapper } = createWrapperWithClient();

      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.status).toBe("all");
      });
    });
  });

  describe("一括ダウンロード（並列ワーカープール・キャッシュ無効化）", () => {
    it("startDownload は未ダウンロード曲のみを AbortSignal 付きでダウンロードし downloadStatus も無効化する", async () => {
      setDownloadedSongs(["song1"]);
      const { wrapper, queryClient } = createWrapperWithClient();
      const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.status).toBe("partial");
      });

      await act(async () => {
        await result.current.startDownload();
      });

      expect(mockOfflineService.downloadSong).toHaveBeenCalledTimes(2);
      expect(mockOfflineService.downloadSong).toHaveBeenCalledWith(
        mockSongs[1],
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(mockOfflineService.downloadSong).toHaveBeenCalledWith(
        mockSongs[2],
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.downloadedSongs],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.storageSize],
      });
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.downloadStatus],
      });
      expect(mockOfflineService.cleanupOrphanedFiles).toHaveBeenCalledTimes(1);
    });

    it("最大 BULK_DOWNLOAD_CONCURRENCY (3) 並列で実行し上限を超えない", async () => {
      const fiveSongs = [
        createMockSong("s1", "S1"),
        createMockSong("s2", "S2"),
        createMockSong("s3", "S3"),
        createMockSong("s4", "S4"),
        createMockSong("s5", "S5"),
      ];
      let activeCount = 0;
      let maxConcurrent = 0;
      mockOfflineService.downloadSong.mockImplementation(async () => {
        activeCount++;
        maxConcurrent = Math.max(maxConcurrent, activeCount);
        await new Promise((r) => setTimeout(r, 15));
        activeCount--;
        return { success: true };
      });

      const { wrapper } = createWrapperWithClient();
      const { result } = renderHook(() => useBulkDownload(fiveSongs), {
        wrapper,
      });

      await act(async () => {
        await result.current.startDownload();
      });

      expect(maxConcurrent).toBe(BULK_DOWNLOAD_CONCURRENCY);
      expect(result.current.progress).toEqual({ current: 5, total: 5 });
    });

    it("状態反映前でも連続して startDownload を呼ぶと二重実行されない", async () => {
      let resolveFirst!: (val: { success: boolean }) => void;
      mockOfflineService.downloadSong.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      );

      const { wrapper } = createWrapperWithClient();
      const { result } = renderHook(() => useBulkDownload([mockSongs[0]]), {
        wrapper,
      });

      let p1!: Promise<void>;
      let p2!: Promise<void>;
      await act(async () => {
        p1 = result.current.startDownload();
        p2 = result.current.startDownload();
      });

      resolveFirst({ success: true });
      await act(async () => {
        await Promise.all([p1, p2]);
      });

      expect(mockOfflineService.downloadSong).toHaveBeenCalledTimes(1);
    });
  });

  describe("一括削除（バッチ化）", () => {
    it("startDelete は deleteSongsBatch を 1 回呼び出し downloadStatus も無効化する", async () => {
      setDownloadedSongs(["song1", "song2", "song3"]);
      const { wrapper, queryClient } = createWrapperWithClient();
      const invalidateSpy = jest.spyOn(queryClient, "invalidateQueries");

      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.status).toBe("all");
      });

      await act(async () => {
        await result.current.startDelete();
      });

      expect(mockOfflineService.deleteSongsBatch).toHaveBeenCalledTimes(1);
      expect(mockOfflineService.deleteSongsBatch).toHaveBeenCalledWith(
        ["song1", "song2", "song3"],
        expect.objectContaining({
          signal: expect.any(AbortSignal),
          onProgress: expect.any(Function),
        }),
      );
      expect(mockOfflineService.deleteSong).not.toHaveBeenCalled();
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: [CACHED_QUERIES.downloadStatus],
      });
    });
  });

  describe("キャンセルと即時再開始", () => {
    it("cancel で AbortSignal が abort され、直後の startDownload 再開始が黙殺されない", async () => {
      const capturedSignals: AbortSignal[] = [];
      let resolveFirstBatch!: (val: { success: boolean; cancelled?: boolean }) => void;

      mockOfflineService.downloadSong
        .mockImplementationOnce((_song, opts) => {
          capturedSignals.push(opts.signal);
          return new Promise((resolve) => {
            resolveFirstBatch = resolve;
          });
        })
        .mockImplementation(async (_song, opts) => {
          capturedSignals.push(opts.signal);
          return { success: true };
        });

      const { wrapper } = createWrapperWithClient();
      const { result } = renderHook(() => useBulkDownload([mockSongs[0]]), {
        wrapper,
      });

      let firstRun!: Promise<void>;
      act(() => {
        firstRun = result.current.startDownload();
      });

      await waitFor(() => {
        expect(result.current.isDownloading).toBe(true);
      });

      // キャンセル実行（まだ最初の Promise は未解決）
      act(() => {
        result.current.cancel();
      });

      expect(capturedSignals[0].aborted).toBe(true);
      expect(result.current.isDownloading).toBe(false);

      // キャンセル直後に即再開始しても黙殺されない
      await act(async () => {
        await result.current.startDownload();
      });

      expect(mockOfflineService.downloadSong).toHaveBeenCalledTimes(2);
      expect(capturedSignals[1].aborted).toBe(false);

      // 古いランが後から解決しても新しい状態を壊さない
      resolveFirstBatch({ success: false, cancelled: true });
      await act(async () => {
        await firstRun;
      });

      expect(result.current.error).toBeNull();
      expect(mockOfflineService.cleanupOrphanedFiles).toHaveBeenCalledTimes(1);
    });
  });

  describe("エラーハンドリングとアンマウント", () => {
    it("ダウンロードに失敗した場合、error が設定される", async () => {
      mockOfflineService.downloadSong.mockResolvedValue({
        success: false,
        error: "Download failed",
      });

      const { wrapper } = createWrapperWithClient();
      const { result } = renderHook(() => useBulkDownload(mockSongs), {
        wrapper,
      });

      await act(async () => {
        await result.current.startDownload();
      });

      expect(result.current.error).toBe("一部の曲のダウンロードに失敗しました");
    });

    it("アンマウント時に AbortSignal を abort して残りのダウンロードを中断する", async () => {
      let capturedSignal: AbortSignal | undefined;
      let resolveFirst!: (val: { success: boolean }) => void;

      mockOfflineService.downloadSong.mockImplementationOnce((_song, opts) => {
        capturedSignal = opts.signal;
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      });

      const { wrapper } = createWrapperWithClient();
      const { result, unmount } = renderHook(
        () => useBulkDownload([mockSongs[0]]),
        { wrapper },
      );

      let downloadPromise!: Promise<void>;
      act(() => {
        downloadPromise = result.current.startDownload();
      });

      await waitFor(() => {
        expect(mockOfflineService.downloadSong).toHaveBeenCalledTimes(1);
      });

      unmount();
      expect(capturedSignal?.aborted).toBe(true);

      resolveFirst({ success: true });
      await downloadPromise;
    });
  });
});
