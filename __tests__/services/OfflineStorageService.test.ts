import { OfflineStorageService } from "@/services/OfflineStorageService";
import * as FileSystem from "expo-file-system/legacy";
import Song from "@/types";
import { db } from "@/lib/db/client";

// db mock を any として扱う
const mockDb = db as any;

// モックの設定
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "/mock/document/directory/",
  getInfoAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  downloadAsync: jest.fn(),
  createDownloadResumable: jest.fn(),
  moveAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
  deleteAsync: jest.fn(),
  getFreeDiskStorageAsync: jest.fn(),
}));

// db クライアントをモック
jest.mock("@/lib/db/client", () => {
  const mockDbObj: Record<string, jest.Mock> = {
    select: jest.fn().mockReturnThis(),
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    onConflictDoNothing: jest.fn().mockReturnThis(),
    run: jest.fn(() => ({ changes: 1 })),
    then: jest.fn((callback) => Promise.resolve([]).then(callback)),
  };
  mockDbObj.transaction = jest.fn((fn: (tx: unknown) => unknown) =>
    fn(mockDbObj),
  );
  return { db: mockDbObj };
});

// drizzle-orm をモック
jest.mock("drizzle-orm", () => ({
  eq: jest.fn(),
  inArray: jest.fn(),
  isNotNull: jest.fn(),
  sql: jest.fn(() => "mock-sql"),
}));

describe("OfflineStorageService", () => {
  let service: OfflineStorageService;
  const mockSong: Song = {
    id: "test-song-id",
    title: "Test Song",
    author: "Test Author",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    user_id: "test-user-id",
    created_at: "2023-01-01T00:00:00.000Z",
  };

  let mockCancelAsync: jest.Mock;
  let mockRemoveSubscription: jest.Mock;
  let mockResumableDownloadAsync: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OfflineStorageService();

    mockCancelAsync = jest.fn().mockResolvedValue(undefined);
    mockRemoveSubscription = jest.fn();
    mockResumableDownloadAsync = jest.fn().mockResolvedValue({ status: 200 });

    // デフォルトのモック動作:
    // .tmp ファイルの検証は exists: true, size: 1024 を返し、それ以外は exists: false を返す
    (FileSystem.getInfoAsync as jest.Mock).mockImplementation(
      async (path: string) => {
        if (path.endsWith(".tmp")) {
          return { exists: true, size: 1024 };
        }
        return { exists: false };
      },
    );
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.createDownloadResumable as jest.Mock).mockImplementation(() => ({
      downloadAsync: mockResumableDownloadAsync,
      cancelAsync: mockCancelAsync,
      removeSubscription: mockRemoveSubscription,
    }));
    (FileSystem.moveAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.readDirectoryAsync as jest.Mock).mockResolvedValue([]);
    (FileSystem.deleteAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.getFreeDiskStorageAsync as jest.Mock).mockResolvedValue(
      100 * 1024 * 1024,
    ); // 100MB

    ((db as any).then as jest.Mock).mockImplementation(
      (callback: (value: unknown[]) => unknown) => {
        return Promise.resolve([]).then(callback);
      },
    );
    ((db as any).run as jest.Mock).mockReturnValue({ changes: 1 });
  });

  describe("ensureDownloadDirectory", () => {
    it("should create download directory if it doesn't exist", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: false,
      });

      await (service as any).ensureDownloadDirectory();

      expect(FileSystem.getInfoAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/",
      );
      expect(FileSystem.makeDirectoryAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/",
        { intermediates: true },
      );
    });

    it("初回確認後はメモ化し、2回目以降の getInfoAsync を省略する", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      await (service as any).ensureDownloadDirectory();
      expect(FileSystem.getInfoAsync).toHaveBeenCalledTimes(2);

      await (service as any).ensureDownloadDirectory();
      expect(FileSystem.getInfoAsync).toHaveBeenCalledTimes(2);
      expect(FileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
    });
  });

  describe("downloadSong", () => {
    it("`.tmp` へダウンロード→サイズ検証→`moveAsync` でアトミック確定し DB を更新する", async () => {
      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });

      // .tmp へダウンロード
      expect(FileSystem.createDownloadResumable).toHaveBeenCalledWith(
        mockSong.song_path,
        "/mock/document/directory/downloads/test-song-id.mp3.tmp",
      );
      // moveAsync で確定
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/test-song-id.mp3.tmp",
        to: "/mock/document/directory/downloads/test-song-id.mp3",
      });
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/images/test-song-id_artwork.jpg.tmp",
        to: "/mock/document/directory/downloads/images/test-song-id_artwork.jpg",
      });

      // DB更新確認
      expect(mockDb.update).toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          songPath: "/mock/document/directory/downloads/test-song-id.mp3",
          imagePath:
            "/mock/document/directory/downloads/images/test-song-id_artwork.jpg",
        }),
      );
    });

    it("ダウンロード後の `.tmp` が 0 バイトの場合は破損扱いにして確定せず削除する", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockImplementation(
        async (path: string) => {
          if (path.endsWith(".tmp")) {
            return { exists: true, size: 0 };
          }
          return { exists: false };
        },
      );

      const result = await service.downloadSong(mockSong);

      expect(result.success).toBe(false);
      expect(FileSystem.moveAsync).not.toHaveBeenCalled();
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/test-song-id.mp3.tmp",
        { idempotent: true },
      );
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it("AbortSignal の abort 時に cancelAsync() で通信を実中断し `.tmp` を削除する", async () => {
      const controller = new AbortController();
      let resolveDownload!: (val: undefined) => void;
      mockResumableDownloadAsync.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDownload = resolve;
          }),
      );
      mockCancelAsync.mockImplementationOnce(async () => {
        resolveDownload(undefined);
      });

      const downloadPromise = service.downloadSong(mockSong, {
        signal: controller.signal,
      });

      for (let i = 0; i < 20 && !resolveDownload; i++) {
        await Promise.resolve();
      }
      controller.abort();

      const result = await downloadPromise;

      expect(result).toEqual({
        success: false,
        cancelled: true,
        error: "Download cancelled",
      });
      expect(mockCancelAsync).toHaveBeenCalledTimes(1);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/test-song-id.mp3.tmp",
        { idempotent: true },
      );
      expect(FileSystem.moveAsync).not.toHaveBeenCalled();
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it("同じ曲の同時ダウンロード要求を1回に重複排除する", async () => {
      let resolveAudio: ((val: { status: number }) => void) | undefined;
      mockResumableDownloadAsync.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveAudio = resolve;
          }),
      );

      const firstPromise = service.downloadSong(mockSong);
      const secondPromise = service.downloadSong(mockSong);

      for (let i = 0; i < 20 && !resolveAudio; i++) {
        await Promise.resolve();
      }
      resolveAudio!({ status: 200 });

      const [res1, res2] = await Promise.all([firstPromise, secondPromise]);

      expect(res1).toEqual({ success: true });
      expect(res2).toEqual({ success: true });
      const audioDownloadCalls = (
        FileSystem.createDownloadResumable as jest.Mock
      ).mock.calls.filter((call) => call[0] === mockSong.song_path);
      expect(audioDownloadCalls).toHaveLength(1);
    });

    it("危険な文字を含む songId は音声・アートワークの両方でサニタイズする", async () => {
      const unsafeSong = { ...mockSong, id: "a/b:c" };
      const result = await service.downloadSong(unsafeSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/a_b_c.mp3.tmp",
        to: "/mock/document/directory/downloads/a_b_c.mp3",
      });
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/images/a_b_c_artwork.jpg.tmp",
        to: "/mock/document/directory/downloads/images/a_b_c_artwork.jpg",
      });
    });

    it("同じタイトルの曲でも曲IDごとに別ファイルへ保存する", async () => {
      const songA = { ...mockSong, id: "song-a", title: "Same Title" };
      const songB = { ...mockSong, id: "song-b", title: "Same Title" };

      await service.downloadSong(songA);
      await service.downloadSong(songB);

      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/song-a.mp3.tmp",
        to: "/mock/document/directory/downloads/song-a.mp3",
      });
      expect(FileSystem.moveAsync).toHaveBeenCalledWith({
        from: "/mock/document/directory/downloads/song-b.mp3.tmp",
        to: "/mock/document/directory/downloads/song-b.mp3",
      });
    });

    it("should not download if valid file already exists", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
        size: 2048,
      });

      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
      expect(mockDb.update).toHaveBeenCalled();
    });

    it("DBに既存のローカルパスがあれば再ダウンロードしない", async () => {
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          { songPath: "/legacy/Test_Song.mp3", imagePath: null },
        ]).then(cb),
      );
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
        size: 2048,
      });

      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it("should handle download failure and clean up `.tmp`", async () => {
      mockResumableDownloadAsync.mockResolvedValueOnce({ status: 404 });

      const result = await service.downloadSong(mockSong);

      expect(result.success).toBe(false);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/test-song-id.mp3.tmp",
        { idempotent: true },
      );
    });

    it("should fail download if free space is insufficient", async () => {
      (FileSystem.getFreeDiskStorageAsync as jest.Mock).mockResolvedValue(
        10 * 1024 * 1024,
      );

      const result = await service.downloadSong(mockSong);

      expect(result.success).toBe(false);
      expect(result.error).toBe("Not enough free storage space.");
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    });

    it("通常完了・HTTPエラー時に DownloadResumable.removeSubscription() を呼び出してリスナーリークを防ぐ", async () => {
      await service.downloadSong(mockSong);
      // 音声・画像の2回分
      expect(mockRemoveSubscription).toHaveBeenCalledTimes(2);

      mockRemoveSubscription.mockClear();
      mockResumableDownloadAsync.mockResolvedValueOnce({ status: 500 });
      await service.downloadSong({ ...mockSong, id: "err-song" });
      expect(mockRemoveSubscription).toHaveBeenCalledTimes(1);
    });

    it("既存アートワークが残っているときに setLocalPaths が失敗しても既存アートワークを削除しない", async () => {
      const errorSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const imagePath =
        "/mock/document/directory/downloads/images/existing-art-song_artwork.jpg";
      const audioPath =
        "/mock/document/directory/downloads/existing-art-song.mp3";

      (FileSystem.getInfoAsync as jest.Mock).mockImplementation(
        async (path: string) => {
          if (path === imagePath || path.endsWith(".tmp")) {
            return { exists: true, size: 1024 };
          }
          return { exists: false };
        },
      );

      // getLocalPaths は空配列、setLocalPaths (update) で DB 例外
      mockDb.set.mockImplementationOnce(() => {
        throw new Error("DB write failed");
      });

      const result = await service.downloadSong({
        ...mockSong,
        id: "existing-art-song",
      });

      expect(result.success).toBe(false);
      // 新規ダウンロードした音声はロールバック削除される
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(audioPath, {
        idempotent: true,
      });
      // 既存のアートワークは削除されない
      expect(FileSystem.deleteAsync).not.toHaveBeenCalledWith(
        imagePath,
        expect.anything(),
      );
      errorSpy.mockRestore();
    });

    it("ローカル DB に未登録の曲（公開プレイリスト等）でも曲行を作成してローカルパスを保存する", async () => {
      ((db as any).run as jest.Mock)
        .mockReturnValueOnce({ changes: 0 }) // 初回 UPDATE: 0件
        .mockReturnValueOnce({ changes: 1 }) // INSERT
        .mockReturnValueOnce({ changes: 1 }); // 再 UPDATE

      const result = await service.downloadSong({
        ...mockSong,
        id: "public-only-song",
      });

      expect(result).toEqual({ success: true });
      expect(mockDb.insert).toHaveBeenCalledTimes(1);
      expect(mockDb.values).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "public-only-song",
          originalSongPath: mockSong.song_path,
          songPath: "/mock/document/directory/downloads/public-only-song.mp3",
        }),
      );
    });
  });

  describe("deleteSong", () => {
    it("should delete song file and clear DB path", async () => {
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          { songPath: "/path/to/song.mp3", imagePath: "/path/to/image.jpg" },
        ]).then(cb),
      );

      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      const result = await service.deleteSong(mockSong.id);

      expect(result.success).toBe(true);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/to/song.mp3", {
        idempotent: true,
      });
      expect(mockDb.update).toHaveBeenCalled();
    });

    it("should handle case when song path not found in DB", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([]).then(cb),
      );

      const result = await service.deleteSong(mockSong.id);

      expect(result.success).toBe(true);
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
      expect(mockDb.update).toHaveBeenCalled();
    });

    it("ダウンロード進行中の曲に対して deleteSong を呼ぶと進行中 DL を中断・待機してから削除する", async () => {
      const eventOrder: string[] = [];
      let resolveDownload!: (val: undefined) => void;
      mockResumableDownloadAsync.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDownload = resolve;
          }),
      );
      mockCancelAsync.mockImplementationOnce(async () => {
        eventOrder.push("dl-cancelled");
        resolveDownload(undefined);
      });
      ((db as any).update as jest.Mock).mockImplementation(() => {
        eventOrder.push("db-update");
        return mockDb;
      });

      const dlPromise = service.downloadSong({
        ...mockSong,
        id: "race-song",
      });
      for (let i = 0; i < 20 && !resolveDownload; i++) {
        await Promise.resolve();
      }

      const deleteResult = await service.deleteSong("race-song");
      const dlResult = await dlPromise;

      expect(dlResult.cancelled).toBe(true);
      expect(deleteResult.success).toBe(true);
      expect(mockCancelAsync).toHaveBeenCalledTimes(1);
      expect(eventOrder[0]).toBe("dl-cancelled");
      expect(eventOrder[eventOrder.length - 1]).toBe("db-update");
    });
  });

  describe("deleteSongsBatch", () => {
    it("getSongPathsBatch + 並列削除 + clearLocalPaths 一括更新で N+1 を回避する", async () => {
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          {
            id: "s1",
            songPath: "/path/s1.mp3",
            originalSongPath: null,
            imagePath: "/path/s1.jpg",
            originalImagePath: null,
          },
          {
            id: "s2",
            songPath: "/path/s2.mp3",
            originalSongPath: null,
            imagePath: null,
            originalImagePath: null,
          },
        ]).then(cb),
      );

      const onProgress = jest.fn();
      const result = await service.deleteSongsBatch(["s1", "s2"], {
        onProgress,
      });

      expect(result).toEqual({
        success: true,
        deletedCount: 2,
        failedCount: 0,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/s1.mp3", {
        idempotent: true,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/s1.jpg", {
        idempotent: true,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/s2.mp3", {
        idempotent: true,
      });
      expect(mockDb.select).toHaveBeenCalledTimes(1);
      expect(mockDb.update).toHaveBeenCalledTimes(1);
      expect(onProgress).toHaveBeenCalledWith(2, 2);
    });

    it("ダウンロード進行中の曲を含む deleteSongsBatch は進行中 DL を中断・待機してから削除する", async () => {
      let resolveDownload!: (val: undefined) => void;
      mockResumableDownloadAsync.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveDownload = resolve;
          }),
      );
      mockCancelAsync.mockImplementationOnce(async () => {
        resolveDownload(undefined);
      });

      const dlPromise = service.downloadSong({
        ...mockSong,
        id: "batch-race-song",
      });
      for (let i = 0; i < 20 && !resolveDownload; i++) {
        await Promise.resolve();
      }

      const deleteResult = await service.deleteSongsBatch(["batch-race-song"]);
      const dlResult = await dlPromise;

      expect(dlResult.cancelled).toBe(true);
      expect(deleteResult.success).toBe(true);
      expect(mockCancelAsync).toHaveBeenCalledTimes(1);
    });
  });

  describe("cleanupOrphanedFiles & clearAllDownloads", () => {
    it("DB スナップショット取得中に完了したダウンロードファイルも誤削除しない", async () => {
      let resolveInFlight!: (val: { status: number }) => void;
      let releaseDbSnapshot!: () => void;
      mockResumableDownloadAsync.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveInFlight = resolve;
          }),
      );
      const inFlightSong = { ...mockSong, id: "in-flight-song" };
      const inFlightPromise = service.downloadSong(inFlightSong);
      for (let i = 0; i < 20 && !resolveInFlight; i++) {
        await Promise.resolve();
      }

      // DB スナップショットには in-flight-song がまだ反映されていない最悪ケース
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        new Promise<unknown[]>((resolve) => {
          releaseDbSnapshot = () => {
            resolve([
              {
                id: "kept-song",
                songPath:
                  "/mock/document/directory/downloads/kept-song.mp3",
                imagePath:
                  "/mock/document/directory/downloads/images/kept-song_artwork.jpg",
              },
            ]);
          };
        }).then(cb),
      );

      (FileSystem.readDirectoryAsync as jest.Mock).mockImplementation(
        async (dir: string) => {
          if (dir === "/mock/document/directory/downloads/") {
            return [
              "images",
              "kept-song.mp3",
              "in-flight-song.mp3",
              "orphan.mp3",
              "crashed.mp3.tmp",
            ];
          }
          if (dir === "/mock/document/directory/downloads/images/") {
            return [
              "kept-song_artwork.jpg",
              "in-flight-song_artwork.jpg",
              "orphan_artwork.jpg",
            ];
          }
          return [];
        },
      );

      const gcPromise = service.cleanupOrphanedFiles();
      for (let i = 0; i < 20 && !releaseDbSnapshot; i++) {
        await Promise.resolve();
      }

      // DB 読み取り待ちの間にダウンロードを完了させ、inFlight からは消す
      resolveInFlight({ status: 200 });
      await inFlightPromise;
      releaseDbSnapshot();
      const gcResult = await gcPromise;

      expect(gcResult.deletedCount).toBe(3);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/orphan.mp3",
        { idempotent: true },
      );
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/crashed.mp3.tmp",
        { idempotent: true },
      );
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/images/orphan_artwork.jpg",
        { idempotent: true },
      );
      expect(FileSystem.deleteAsync).not.toHaveBeenCalledWith(
        "/mock/document/directory/downloads/kept-song.mp3",
        expect.anything(),
      );
      expect(FileSystem.deleteAsync).not.toHaveBeenCalledWith(
        "/mock/document/directory/downloads/in-flight-song.mp3",
        expect.anything(),
      );
    });

    it("cleanup 実行中の新規ダウンロードは完了を待ち、並行 cleanup は1回に集約する", async () => {
      let releaseRead!: () => void;
      let readCalls = 0;
      let downloadReads = 0;
      (FileSystem.readDirectoryAsync as jest.Mock).mockImplementation(
        async (dir: string) => {
          readCalls++;
          if (
            dir === "/mock/document/directory/downloads/" &&
            ++downloadReads === 1
          ) {
            await new Promise<void>((resolve) => {
              releaseRead = resolve;
            });
          }
          return [];
        },
      );

      const firstCleanup = service.cleanupOrphanedFiles();
      const secondCleanup = service.cleanupOrphanedFiles();
      for (let i = 0; i < 20 && !releaseRead; i++) {
        await Promise.resolve();
      }

      const downloadPromise = service.downloadSong(mockSong);
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();

      releaseRead();
      await Promise.all([firstCleanup, secondCleanup, downloadPromise]);
      expect(readCalls).toBe(4);
      expect(FileSystem.createDownloadResumable).toHaveBeenCalled();
    });

    it("削除処理中の同じ曲の再ダウンロードは削除完了まで待機する", async () => {
      const order: string[] = [];
      let releaseDelete!: () => void;
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          {
            id: "delete-race-song",
            songPath: "/path/delete-race-song.mp3",
            imagePath: null,
          },
        ]).then(cb),
      );
      (FileSystem.deleteAsync as jest.Mock).mockImplementation(
        async (path: string) => {
          if (path === "/path/delete-race-song.mp3") {
            order.push("delete:start");
            await new Promise<void>((resolve) => {
              releaseDelete = resolve;
            });
            order.push("delete:end");
          }
        },
      );
      (FileSystem.createDownloadResumable as jest.Mock).mockImplementation(() => {
        order.push("download:start");
        return {
          downloadAsync: mockResumableDownloadAsync,
          cancelAsync: mockCancelAsync,
          removeSubscription: mockRemoveSubscription,
        };
      });

      const deletePromise = service.deleteSongsBatch(["delete-race-song"]);
      for (let i = 0; i < 20 && !releaseDelete; i++) {
        await Promise.resolve();
      }

      const downloadPromise = service.downloadSong({
        ...mockSong,
        id: "delete-race-song",
      });
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      expect(order).toEqual(["delete:start"]);

      releaseDelete();
      await deletePromise;
      await downloadPromise;
      expect(order.slice(0, 3)).toEqual([
        "delete:start",
        "delete:end",
        "download:start",
      ]);
      expect(order.slice(3).every((event) => event === "download:start")).toBe(
        true,
      );
    });

    it("pendingDelete 待機中に cleanup が始まった場合、削除完了後も cleanup 完了までダウンロードしない", async () => {
      let releaseDelete!: () => void;
      let releaseRead!: () => void;
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          {
            id: "delete-then-cleanup-song",
            songPath: "/path/delete-then-cleanup-song.mp3",
            imagePath: null,
          },
        ]).then(cb),
      );
      (FileSystem.deleteAsync as jest.Mock).mockImplementation(
        async (path: string) => {
          if (path === "/path/delete-then-cleanup-song.mp3") {
            await new Promise<void>((resolve) => {
              releaseDelete = resolve;
            });
          }
        },
      );
      (FileSystem.readDirectoryAsync as jest.Mock).mockImplementation(
        async (dir: string) => {
          if (dir === "/mock/document/directory/downloads/") {
            await new Promise<void>((resolve) => {
              releaseRead = resolve;
            });
          }
          return [];
        },
      );

      const deletePromise = service.deleteSongsBatch([
        "delete-then-cleanup-song",
      ]);
      for (let i = 0; i < 20 && !releaseDelete; i++) {
        await Promise.resolve();
      }

      const downloadPromise = service.downloadSong({
        ...mockSong,
        id: "delete-then-cleanup-song",
      });
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }

      const cleanupPromise = service.cleanupOrphanedFiles();
      for (let i = 0; i < 20 && !releaseRead; i++) {
        await Promise.resolve();
      }

      releaseDelete();
      await deletePromise;
      for (let i = 0; i < 10; i++) {
        await Promise.resolve();
      }
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();

      releaseRead();
      await cleanupPromise;
      await downloadPromise;
      expect(FileSystem.createDownloadResumable).toHaveBeenCalled();
    });

    it("cleanup 実行中に再呼び出しされた場合は完了後にもう一度走査する", async () => {
      let releaseFirstRead!: () => void;
      let downloadReadCount = 0;
      (FileSystem.readDirectoryAsync as jest.Mock).mockImplementation(
        async (dir: string) => {
          if (dir === "/mock/document/directory/downloads/") {
            downloadReadCount++;
            if (downloadReadCount === 1) {
              await new Promise<void>((resolve) => {
                releaseFirstRead = resolve;
              });
              return [];
            }
            return ["late-orphan.mp3"];
          }
          return [];
        },
      );

      const firstCleanup = service.cleanupOrphanedFiles();
      const secondCleanup = service.cleanupOrphanedFiles();
      for (let i = 0; i < 20 && !releaseFirstRead; i++) {
        await Promise.resolve();
      }

      releaseFirstRead();
      const [firstResult, secondResult] = await Promise.all([
        firstCleanup,
        secondCleanup,
      ]);

      expect(downloadReadCount).toBe(2);
      expect(firstResult.deletedCount).toBe(1);
      expect(secondResult.deletedCount).toBe(1);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/late-orphan.mp3",
        { idempotent: true },
      );
    });

    it("clearAllDownloads は全DBレコード削除後に実ディレクトリの孤立ファイル・.tmp も清掃する", async () => {
      const mockRows = [
        { id: "1", songPath: "/path/1.mp3", imagePath: "/path/1.jpg" },
        { id: "2", songPath: "/path/2.mp3", imagePath: null },
      ];

      ((db as any).then as jest.Mock)
        .mockImplementationOnce((cb) => Promise.resolve(mockRows).then(cb))
        .mockImplementationOnce((cb) => Promise.resolve([]).then(cb))
        .mockImplementationOnce((cb) => Promise.resolve([]).then(cb));

      (FileSystem.readDirectoryAsync as jest.Mock).mockImplementation(
        async (dir: string) => {
          if (dir === "/mock/document/directory/downloads/") {
            return ["images", "stray.mp3.tmp"];
          }
          return [];
        },
      );

      const result = await service.clearAllDownloads();

      expect(result).toEqual({ success: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/1.mp3", {
        idempotent: true,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        "/mock/document/directory/downloads/stray.mp3.tmp",
        { idempotent: true },
      );
      expect(mockDb.update).toHaveBeenCalledTimes(1);
    });
  });

  describe("getDownloadedSongsSize", () => {
    it("should return total size of downloaded songs and images", async () => {
      const mockRows = [
        {
          id: "1",
          title: "Song 1",
          songPath: "/path/1.mp3",
          imagePath: "/path/1.jpg",
          userId: "user1",
        },
        {
          id: "2",
          title: "Song 2",
          songPath: "/path/2.mp3",
          imagePath: "/path/2.jpg",
          userId: "user1",
        },
      ];

      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve(mockRows).then(cb),
      );

      (FileSystem.getInfoAsync as jest.Mock)
        .mockResolvedValueOnce({ exists: true, size: 1000000 })
        .mockResolvedValueOnce({ exists: true, size: 50000 })
        .mockResolvedValueOnce({ exists: true, size: 2000000 })
        .mockResolvedValueOnce({ exists: true, size: 60000 });

      const size = await service.getDownloadedSongsSize();
      expect(size).toBe(3110000);
    });
  });
});
