import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { getOfflineStorageService } from "@/hooks/audio/TrackPlayer/utils";
import { useDownloadedSongs } from "@/hooks/downloads/useDownloadedSongs";
import { CACHED_QUERIES } from "@/constants";
import Song from "@/types";

/** 一括ダウンロードの同時並列数（空き容量チェック競合や帯域圧迫を防ぐため 2〜3 件上限） */
export const BULK_DOWNLOAD_CONCURRENCY = 3;

export type BulkDownloadStatus = "none" | "partial" | "all";

export interface BulkDownloadProgress {
  current: number;
  total: number;
}

export interface UseBulkDownloadResult {
  /** ダウンロード状態: 'none' = 未ダウンロード, 'partial' = 一部, 'all' = 全曲 */
  status: BulkDownloadStatus;
  /** ダウンロード済み曲数 */
  downloadedCount: number;
  /** 総曲数 */
  totalCount: number;
  /** ダウンロード中かどうか */
  isDownloading: boolean;
  /** ダウンロード進捗 */
  progress: BulkDownloadProgress;
  /** エラーメッセージ */
  error: string | null;
  /** ダウンロード開始 */
  startDownload: () => Promise<void>;
  /** 削除開始 */
  startDelete: () => Promise<void>;
  /** キャンセル */
  cancel: () => void;
  /** 状態を再チェック */
  refresh: () => Promise<void>;
}

interface BulkExecutionRefs {
  isRunningRef: React.MutableRefObject<boolean>;
  isMountedRef: React.MutableRefObject<boolean>;
  runIdRef: React.MutableRefObject<number>;
  abortControllerRef: React.MutableRefObject<AbortController | null>;
}

interface BulkDownloadParams extends BulkExecutionRefs {
  songs: Song[];
  downloadedIdSet: Set<string>;
  queryClient: QueryClient;
  setIsDownloading: (value: boolean) => void;
  setError: (error: string | null) => void;
  setProgress: (progress: BulkDownloadProgress) => void;
}

interface BulkDeleteParams extends BulkExecutionRefs {
  songs: Song[];
  queryClient: QueryClient;
  setIsDownloading: (value: boolean) => void;
  setError: (error: string | null) => void;
  setProgress: (progress: BulkDownloadProgress) => void;
}

function invalidateDownloadCaches(queryClient: QueryClient): void {
  queryClient.invalidateQueries({
    queryKey: [CACHED_QUERIES.downloadedSongs],
  });
  queryClient.invalidateQueries({
    queryKey: [CACHED_QUERIES.storageSize],
  });
  queryClient.invalidateQueries({
    queryKey: [CACHED_QUERIES.downloadStatus],
  });
}

/**
 * 未ダウンロード曲を並列ワーカープール（最大 3 並列）で一括ダウンロードする
 */
async function executeBulkDownload({
  songs,
  downloadedIdSet,
  isRunningRef,
  isMountedRef,
  runIdRef,
  abortControllerRef,
  queryClient,
  setIsDownloading,
  setError,
  setProgress,
}: BulkDownloadParams): Promise<void> {
  if (isRunningRef.current) return;
  isRunningRef.current = true;

  const currentRunId = ++runIdRef.current;
  const controller = new AbortController();
  abortControllerRef.current = controller;

  setIsDownloading(true);
  setError(null);

  try {
    const offlineService = getOfflineStorageService();
    const songsToDownload = songs.filter(
      (song) => !downloadedIdSet.has(song.id),
    );

    if (controller.signal.aborted || !isMountedRef.current) return;

    setProgress({ current: 0, total: songsToDownload.length });

    let completedCount = 0;
    let failCount = 0;
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < songsToDownload.length) {
        if (
          controller.signal.aborted ||
          !isMountedRef.current ||
          runIdRef.current !== currentRunId
        ) {
          break;
        }

        const song = songsToDownload[nextIndex++];
        const result = await offlineService.downloadSong(song, {
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          !isMountedRef.current ||
          runIdRef.current !== currentRunId
        ) {
          break;
        }

        if (!result.success && !result.cancelled) {
          failCount++;
        }

        completedCount++;
        setProgress({
          current: completedCount,
          total: songsToDownload.length,
        });
      }
    };

    const workerCount = Math.min(
      BULK_DOWNLOAD_CONCURRENCY,
      songsToDownload.length,
    );
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    // 最新 run の完了時のみ、途中クラッシュ等で残留した孤立ファイルを回収する。
    // キャンセル済み旧 run が新 run のダウンロード中に GC を走らせないための世代チェック。
    if (
      isMountedRef.current &&
      runIdRef.current === currentRunId &&
      typeof offlineService.cleanupOrphanedFiles === "function"
    ) {
      await offlineService.cleanupOrphanedFiles().catch((cleanupError) => {
        console.warn("Failed to cleanup orphaned download files:", cleanupError);
      });
    }

    if (
      isMountedRef.current &&
      runIdRef.current === currentRunId &&
      failCount > 0 &&
      !controller.signal.aborted
    ) {
      setError("一部の曲のダウンロードに失敗しました");
    }

    invalidateDownloadCaches(queryClient);
  } finally {
    if (runIdRef.current === currentRunId) {
      isRunningRef.current = false;
      abortControllerRef.current = null;
      if (isMountedRef.current) {
        setIsDownloading(false);
      }
    }
  }
}

/**
 * ダウンロード済み曲をバッチ削除（getSongPathsBatch + 並列ファイル削除 + clearLocalPaths）する
 */
async function executeBulkDelete({
  songs,
  isRunningRef,
  isMountedRef,
  runIdRef,
  abortControllerRef,
  queryClient,
  setIsDownloading,
  setError,
  setProgress,
}: BulkDeleteParams): Promise<void> {
  if (isRunningRef.current) return;
  isRunningRef.current = true;

  const currentRunId = ++runIdRef.current;
  const controller = new AbortController();
  abortControllerRef.current = controller;

  setIsDownloading(true);
  setError(null);

  try {
    const offlineService = getOfflineStorageService();
    setProgress({ current: 0, total: songs.length });

    const result = await offlineService.deleteSongsBatch(
      songs.map((song) => song.id),
      {
        signal: controller.signal,
        onProgress: (current, total) => {
          if (
            isMountedRef.current &&
            runIdRef.current === currentRunId &&
            !controller.signal.aborted
          ) {
            setProgress({ current, total });
          }
        },
      },
    );

    if (
      isMountedRef.current &&
      runIdRef.current === currentRunId &&
      result.failedCount > 0 &&
      !controller.signal.aborted
    ) {
      setError("一部の曲の削除に失敗しました");
    }

    invalidateDownloadCaches(queryClient);
  } finally {
    if (runIdRef.current === currentRunId) {
      isRunningRef.current = false;
      abortControllerRef.current = null;
      if (isMountedRef.current) {
        setIsDownloading(false);
      }
    }
  }
}

/**
 * 一括ダウンロード/削除機能を提供するフック
 *
 * ダウンロード済み状態の判定は `useDownloadedSongs` の TanStack Query キャッシュから
 * O(1) の Set 派生で統合し、常駐マウント時の個別 DB クエリおよび他画面との状態分断を解消する。
 *
 * @param songs 対象の曲リスト
 * @returns 一括ダウンロード操作用の状態と関数
 */
export function useBulkDownload(songs: Song[]): UseBulkDownloadResult {
  const queryClient = useQueryClient();
  const { songs: downloadedSongs, refresh: refreshDownloadedSongs } =
    useDownloadedSongs();

  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState<BulkDownloadProgress>({
    current: 0,
    total: 0,
  });
  const [error, setError] = useState<string | null>(null);

  // キャンセル・二重実行防止・世代管理・アンマウント管理用の Ref
  const isRunningRef = useRef(false);
  const isMountedRef = useRef(true);
  const runIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      isRunningRef.current = false;
    };
  }, []);

  const uniqueSongs = useMemo(() => {
    const seen = new Set<string>();
    const result: Song[] = [];
    for (const song of songs) {
      if (!seen.has(song.id)) {
        seen.add(song.id);
        result.push(song);
      }
    }
    return result;
  }, [songs]);

  const downloadedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const song of downloadedSongs) {
      set.add(song.id);
    }
    return set;
  }, [downloadedSongs]);

  const totalCount = uniqueSongs.length;

  const downloadedCount = useMemo(() => {
    let count = 0;
    for (const song of uniqueSongs) {
      if (downloadedIdSet.has(song.id)) {
        count++;
      }
    }
    return count;
  }, [uniqueSongs, downloadedIdSet]);

  const status: BulkDownloadStatus =
    totalCount === 0 || downloadedCount === 0
      ? "none"
      : downloadedCount === totalCount
        ? "all"
        : "partial";

  /**
   * 未ダウンロード曲を並列ダウンロード
   */
  const startDownload = useCallback(async () => {
    await executeBulkDownload({
      songs: uniqueSongs,
      downloadedIdSet,
      isRunningRef,
      isMountedRef,
      runIdRef,
      abortControllerRef,
      queryClient,
      setIsDownloading,
      setError,
      setProgress,
    });
  }, [uniqueSongs, downloadedIdSet, queryClient]);

  /**
   * ダウンロード済み曲を一括削除
   */
  const startDelete = useCallback(async () => {
    await executeBulkDelete({
      songs: uniqueSongs,
      isRunningRef,
      isMountedRef,
      runIdRef,
      abortControllerRef,
      queryClient,
      setIsDownloading,
      setError,
      setProgress,
    });
  }, [uniqueSongs, queryClient]);

  /**
   * ダウンロード/削除を即座に実中断し、直後の再開始を受け付けられる状態へ戻す
   */
  const cancel = useCallback(() => {
    runIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    isRunningRef.current = false;
    setIsDownloading(false);
    invalidateDownloadCaches(queryClient);
  }, [queryClient]);

  /**
   * 状態を再チェック（useDownloadedSongs キャッシュを再取得）
   */
  const refresh = useCallback(async () => {
    await refreshDownloadedSongs();
  }, [refreshDownloadedSongs]);

  return {
    status,
    downloadedCount,
    totalCount,
    isDownloading,
    progress,
    error,
    startDownload,
    startDelete,
    cancel,
    refresh,
  };
}
