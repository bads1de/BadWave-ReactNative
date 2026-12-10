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
  deleteAsync: jest.fn(),
  getFreeDiskStorageAsync: jest.fn(),
}));

// db クライアントをモック
jest.mock("@/lib/db/client", () => {
  const mockDbObj = {
    select: jest.fn().mockReturnThis(),
    from: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    // Promise として振る舞うための setup
    then: jest.fn((callback) => Promise.resolve([]).then(callback)),
  };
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

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OfflineStorageService();

    // デフォルトのモック動作
    (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: false });
    (FileSystem.makeDirectoryAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({ status: 200 });
    (FileSystem.deleteAsync as jest.Mock).mockResolvedValue(undefined);
    (FileSystem.getFreeDiskStorageAsync as jest.Mock).mockResolvedValue(
      100 * 1024 * 1024,
    ); // 100MB

    // DBモックのリセット (デフォルトは空配列を返す)
    // 注意: mockReturnThis() はリセットされると消えるので、再度設定が必要かもしれないが、
    // jest.clearAllMocks() は mock.calls と mock.instances をクリアするだけで実装は保持されるはず。
    //念のため実装を確認
    ((db as any).then as jest.Mock).mockImplementation((callback: (value: unknown[]) => unknown) => {
      return Promise.resolve([]).then(callback);
    });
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

    it("should not create download directory if it already exists", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });
      // clearAllMocks from constructor call
      jest.clearAllMocks();

      await (service as any).ensureDownloadDirectory();

      expect(FileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
    });
  });

  describe("downloadSong", () => {
    it("should download a song and update DB", async () => {
      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });

      // ダウンロード確認
      expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
        mockSong.song_path,
        "/mock/document/directory/downloads/test-song-id.mp3",
      );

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

    it("同じ曲の同時ダウンロード要求を1回に重複排除する", async () => {
      let resolveAudio: ((val: { status: number }) => void) | undefined;
      (FileSystem.downloadAsync as jest.Mock).mockImplementationOnce(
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
        FileSystem.downloadAsync as jest.Mock
      ).mock.calls.filter((call) => call[0] === mockSong.song_path);
      expect(audioDownloadCalls).toHaveLength(1);
    });

    it("危険な文字を含む songId は音声・アートワークの両方でサニタイズする", async () => {
      const unsafeSong = { ...mockSong, id: "a/b:c" };
      const result = await service.downloadSong(unsafeSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
        unsafeSong.song_path,
        "/mock/document/directory/downloads/a_b_c.mp3",
      );
      expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
        unsafeSong.image_path,
        "/mock/document/directory/downloads/images/a_b_c_artwork.jpg",
      );
    });

    it("同じタイトルの曲でも曲IDごとに別ファイルへ保存する", async () => {
      const songA = { ...mockSong, id: "song-a", title: "Same Title" };
      const songB = { ...mockSong, id: "song-b", title: "Same Title" };

      await service.downloadSong(songA);
      await service.downloadSong(songB);

      expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
        songA.song_path,
        "/mock/document/directory/downloads/song-a.mp3",
      );
      expect(FileSystem.downloadAsync).toHaveBeenCalledWith(
        songB.song_path,
        "/mock/document/directory/downloads/song-b.mp3",
      );
    });

    it("should not download if file already exists", async () => {
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.downloadAsync).not.toHaveBeenCalled();

      // DB更新は走る
      expect(mockDb.update).toHaveBeenCalled();
    });

    it("DBに既存のローカルパスがあれば再ダウンロードしない", async () => {
      // 旧バージョンで保存したタイトル名ベースのパス
      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve([
          { songPath: "/legacy/Test_Song.mp3", imagePath: null },
        ]).then(cb),
      );
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      const result = await service.downloadSong(mockSong);

      expect(result).toEqual({ success: true });
      expect(FileSystem.downloadAsync).not.toHaveBeenCalled();
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it("should handle download failure", async () => {
      (FileSystem.downloadAsync as jest.Mock).mockResolvedValue({
        status: 404,
      });

      const result = await service.downloadSong(mockSong);

      expect(result.success).toBe(false);
    });

    it("should fail download if free space is insufficient", async () => {
      // 50MB未満の空き容量をモック
      (FileSystem.getFreeDiskStorageAsync as jest.Mock).mockResolvedValue(
        10 * 1024 * 1024,
      );

      const result = await service.downloadSong(mockSong);

      expect(result.success).toBe(false);
      expect(result.error).toBe("Not enough free storage space.");
      expect(FileSystem.downloadAsync).not.toHaveBeenCalled();
    });
  });

  describe("deleteSong", () => {
    it("should delete song file and clear DB path", async () => {
      // getLocalPaths -> [{ songPath, imagePath }]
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

      // DB更新確認 (songPath/imagePath: null)
      expect(mockDb.update).toHaveBeenCalled();
      expect(mockDb.set).toHaveBeenCalledWith(
        expect.objectContaining({
          songPath: null,
          imagePath: null,
          downloadedAt: null,
        }),
      );
    });

    it("should handle case when song path not found in DB", async () => {
      // getSongLocalPath -> []
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([]).then(cb),
      );

      const result = await service.deleteSong(mockSong.id);

      expect(result.success).toBe(true);
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();

      // updateは走る
      expect(mockDb.update).toHaveBeenCalled();
    });
  });

  describe("getDownloadedSongs", () => {
    it("should return songs from SQLite", async () => {
      const mockRows = [
        {
          id: "1",
          title: "Song 1",
          songPath: "/path/1.mp3",
          imagePath: "/path/1.jpg",
          userId: "user1",
        },
      ];

      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve(mockRows).then(cb),
      );
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      const songs = await service.getDownloadedSongs();

      expect(songs).toHaveLength(1);
      expect(songs[0].id).toBe("1");
      expect(mockDb.select).toHaveBeenCalled();
    });
  });

  describe("getSongLocalPath", () => {
    it("should return path from SQLite", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([{ songPath: "/path/song.mp3" }]).then(cb),
      );
      (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({
        exists: true,
      });

      const path = await service.getSongLocalPath("1");
      expect(path).toBe("/path/song.mp3");
    });

    it("should return null if not in SQLite", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([]).then(cb),
      );

      const path = await service.getSongLocalPath("1");
      expect(path).toBeNull();
    });
  });

  describe("getSongPathsBatch", () => {
    it("should return a map of local and original paths for given ids", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([
          {
            id: "s1",
            songPath: "/local/s1.mp3",
            originalSongPath: "https://remote/s1.mp3",
          },
          { id: "s2", songPath: null, originalSongPath: "https://remote/s2.mp3" },
        ]).then(cb),
      );

      const map = await service.getSongPathsBatch(["s1", "s2"]);

      expect(map.size).toBe(2);
      expect(map.get("s1")).toEqual({
        localPath: "/local/s1.mp3",
        originalPath: "https://remote/s1.mp3",
      });
      expect(map.get("s2")).toEqual({
        localPath: null,
        originalPath: "https://remote/s2.mp3",
      });
      expect(mockDb.select).toHaveBeenCalled();
    });

    it("should return an empty map for empty input without querying", async () => {
      const map = await service.getSongPathsBatch([]);

      expect(map.size).toBe(0);
      expect(mockDb.select).not.toHaveBeenCalled();
    });

    it("should filter out invalid ids and skip querying when none remain", async () => {
      const map = await service.getSongPathsBatch([
        "",
        null as unknown as string,
        undefined as unknown as string,
      ]);

      expect(map.size).toBe(0);
      expect(mockDb.select).not.toHaveBeenCalled();
    });

    it("大量のIDは分割してクエリする（SQLiteのバインド上限対策）", async () => {
      const ids = Array.from({ length: 501 }, (_, i) => `id-${i}`);
      ((db as any).then as jest.Mock)
        .mockImplementationOnce((cb) =>
          Promise.resolve([
            { id: "id-0", songPath: "/a.mp3", originalSongPath: null },
          ]).then(cb),
        )
        .mockImplementationOnce((cb) =>
          Promise.resolve([
            { id: "id-500", songPath: "/b.mp3", originalSongPath: null },
          ]).then(cb),
        );

      const map = await service.getSongPathsBatch(ids);

      expect(mockDb.select).toHaveBeenCalledTimes(2);
      expect(map.get("id-0")).toEqual({
        localPath: "/a.mp3",
        originalPath: null,
      });
      expect(map.get("id-500")).toEqual({
        localPath: "/b.mp3",
        originalPath: null,
      });
    });

    it("imagePath と originalImagePath が取得結果に含まれる場合、localImagePath と originalImagePath も返す", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([
          {
            id: "s1",
            songPath: "/local/s1.mp3",
            originalSongPath: "https://remote/s1.mp3",
            imagePath: "/local/s1.jpg",
            originalImagePath: "https://remote/s1.jpg",
          },
        ]).then(cb),
      );

      const map = await service.getSongPathsBatch(["s1"]);

      expect(map.get("s1")).toEqual({
        localPath: "/local/s1.mp3",
        originalPath: "https://remote/s1.mp3",
        localImagePath: "/local/s1.jpg",
        originalImagePath: "https://remote/s1.jpg",
      });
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

      // ファイルサイズのモック
      (FileSystem.getInfoAsync as jest.Mock)
        .mockResolvedValueOnce({ exists: true, size: 1000000 }) // song 1
        .mockResolvedValueOnce({ exists: true, size: 50000 }) // image 1
        .mockResolvedValueOnce({ exists: true, size: 2000000 }) // song 2
        .mockResolvedValueOnce({ exists: true, size: 60000 }); // image 2

      const size = await service.getDownloadedSongsSize();
      expect(size).toBe(3110000); // 1000000 + 50000 + 2000000 + 60000
    });

    it("should return 0 when no songs are downloaded", async () => {
      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve([]).then(cb),
      );

      const size = await service.getDownloadedSongsSize();
      expect(size).toBe(0);
    });

    it("should skip files that don't exist", async () => {
      const mockRows = [
        {
          id: "1",
          title: "Song 1",
          songPath: "/path/1.mp3",
          imagePath: "/path/1.jpg",
          userId: "user1",
        },
      ];

      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve(mockRows).then(cb),
      );

      (FileSystem.getInfoAsync as jest.Mock)
        .mockResolvedValueOnce({ exists: false }) // song doesn't exist
        .mockResolvedValueOnce({ exists: true, size: 50000 }); // image exists

      const size = await service.getDownloadedSongsSize();
      expect(size).toBe(50000);
    });

    it("一部のファイル情報取得に失敗しても残りの合計を返す", async () => {
      const mockRows = [
        { id: "1", songPath: "/path/1.mp3", imagePath: "/path/1.jpg" },
      ];

      ((db as any).then as jest.Mock).mockImplementation((cb) =>
        Promise.resolve(mockRows).then(cb),
      );

      (FileSystem.getInfoAsync as jest.Mock)
        .mockRejectedValueOnce(new Error("stat failed"))
        .mockResolvedValueOnce({ exists: true, size: 50000 });

      const size = await service.getDownloadedSongsSize();
      expect(size).toBe(50000);
    });
  });

  describe("clearAllDownloads", () => {
    it("全ファイルを削除し、DBパスを一括でクリアする", async () => {
      const mockRows = [
        { id: "1", songPath: "/path/1.mp3", imagePath: "/path/1.jpg" },
        { id: "2", songPath: "/path/2.mp3", imagePath: null },
      ];

      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve(mockRows).then(cb),
      );

      const result = await service.clearAllDownloads();

      expect(result).toEqual({ success: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/1.mp3", {
        idempotent: true,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/1.jpg", {
        idempotent: true,
      });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith("/path/2.mp3", {
        idempotent: true,
      });
      expect(mockDb.update).toHaveBeenCalledTimes(1);
      expect(mockDb.set).toHaveBeenCalledWith({
        songPath: null,
        imagePath: null,
        downloadedAt: null,
      });
    });

    it("大量の曲は分割してUPDATEする（SQLiteのバインド上限対策）", async () => {
      const mockRows = Array.from({ length: 501 }, (_, i) => ({
        id: `id-${i}`,
        songPath: `/path/${i}.mp3`,
        imagePath: null,
      }));

      ((db as any).then as jest.Mock).mockImplementationOnce((cb) =>
        Promise.resolve(mockRows).then(cb),
      );

      const result = await service.clearAllDownloads();

      expect(result).toEqual({ success: true });
      expect(mockDb.update).toHaveBeenCalledTimes(2);
    });
  });
});
