import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import * as utils from "@/hooks/audio/TrackPlayer/utils";
import {
  convertSongToTrack,
  convertToTracks,
} from "@/hooks/audio/TrackPlayer/utils";
import Song from "@/types";
import { OfflineStorageService } from "@/services/OfflineStorageService";
import clearLocalPaths from "@/actions/download/clearLocalPaths";
import * as FileSystem from "expo-file-system/legacy";

// expo-file-system のモック（readDirectoryAsync による O(1) 照合＋旧パス用 getInfoAsync）
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "/mock/doc/",
  getInfoAsync: jest.fn(),
  readDirectoryAsync: jest.fn(),
}));

jest.mock("@/actions/download/clearLocalPaths", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined),
}));

// OfflineStorageServiceのモック
jest.mock("@/services/OfflineStorageService", () => {
  const instance = {
    getSongLocalPath: jest.fn(),
    isSongDownloaded: jest.fn(),
    getSongPathsBatch: jest.fn(),
    deleteSong: jest.fn(),
  };
  return {
    OfflineStorageService: jest.fn(() => instance),
  };
});

describe("TrackPlayer utils - Edge Cases", () => {
  let mockOfflineStorageService: jest.Mocked<OfflineStorageService>;
  const mockReadDirectoryAsync =
    FileSystem.readDirectoryAsync as unknown as jest.Mock<
      (path: string) => Promise<string[]>
    >;
  const mockGetInfoAsync = FileSystem.getInfoAsync as unknown as jest.Mock<
    (path: string) => Promise<{ exists: boolean }>
  >;
  const mockClearLocalPaths = clearLocalPaths as unknown as jest.Mock<
    (ids: string[]) => Promise<void>
  >;

  const mockSong: Song = {
    id: "song-1",
    title: "Test Song",
    author: "Test Artist",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    user_id: "test-user",
    created_at: "2023-01-01T00:00:00.000Z",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockOfflineStorageService =
      new OfflineStorageService() as jest.Mocked<OfflineStorageService>;

    jest
      .spyOn(utils, "getOfflineStorageService")
      .mockReturnValue(mockOfflineStorageService);

    mockOfflineStorageService.getSongLocalPath.mockResolvedValue(null);
    mockOfflineStorageService.getSongPathsBatch.mockResolvedValue(new Map());
    mockOfflineStorageService.deleteSong.mockResolvedValue({ success: true });
    mockReadDirectoryAsync.mockResolvedValue([]);
    mockGetInfoAsync.mockResolvedValue({ exists: false });
    mockClearLocalPaths.mockResolvedValue(undefined);
  });

  describe("convertSongToTrack - Edge Cases", () => {
    it("should handle song with missing properties", async () => {
      const incompleteSong = {
        id: "incomplete-song",
        title: "Incomplete Song",
        image_path: "https://example.com/image.jpg",
        song_path: "https://example.com/song.mp3",
        user_id: "test-user",
        created_at: "2023-01-01T00:00:00.000Z",
      } as Song;

      const track = await convertSongToTrack(incompleteSong);

      expect(track).toEqual({
        mediaId: incompleteSong.id,
        url: incompleteSong.song_path,
        title: incompleteSong.title,
        artist: "",
        artworkUrl: incompleteSong.image_path,
      });
    });

    it("should handle errors during local path retrieval", async () => {
      mockOfflineStorageService.getSongLocalPath.mockRejectedValue(
        new Error("Storage error"),
      );

      const track = await convertSongToTrack(mockSong);

      expect(track).toEqual({
        mediaId: mockSong.id,
        url: mockSong.song_path,
        title: mockSong.title,
        artist: mockSong.author,
        artworkUrl: mockSong.image_path,
      });
    });

    it("should handle song with empty image_path", async () => {
      const songWithoutImage = {
        ...mockSong,
        image_path: "",
      };

      const track = await convertSongToTrack(songWithoutImage);

      expect(track).toEqual({
        mediaId: songWithoutImage.id,
        url: songWithoutImage.song_path,
        title: songWithoutImage.title,
        artist: songWithoutImage.author,
        artworkUrl: "",
      });
    });
  });

  describe("convertToTracks - Edge Cases", () => {
    it("should handle undefined input", async () => {
      const tracks = await convertToTracks(undefined as unknown as Song[]);

      expect(tracks).toEqual([]);
      expect(mockOfflineStorageService.getSongLocalPath).not.toHaveBeenCalled();
    });

    it("should handle songs with invalid IDs", async () => {
      const songsWithInvalidIds = [
        { ...mockSong, id: "" },
        { ...mockSong, id: null as unknown as string },
      ];

      const tracks = await convertToTracks(songsWithInvalidIds);

      expect(tracks.length).toBe(2);
      expect(tracks[0].mediaId).toBe("");
      expect(tracks[1].mediaId).toBe("");
    });

    it("should handle mixed valid and invalid songs", async () => {
      const mixedSongs = [
        mockSong,
        {} as Song,
        { ...mockSong, id: "song-3", song_path: "" } as Song,
      ];

      const tracks = await convertToTracks(mixedSongs);

      expect(tracks.length).toBe(3);
      expect(tracks[0].url).toBeDefined();
      expect(tracks[1].url).toBe("");
      expect(tracks[2].url).toBe("");
    });

    it("should propagate errors from batch path retrieval", async () => {
      mockOfflineStorageService.getSongPathsBatch.mockRejectedValue(
        new Error("Batch path error"),
      );

      const songs = [mockSong, { ...mockSong, id: "song-2" }];

      await expect(convertToTracks(songs)).rejects.toThrow("Batch path error");
    });
  });

  describe("convertToTracks - バッチパス取得＋readDirectoryAsync O(1) 照合", () => {
    it("should fetch all paths once via getSongPathsBatch and skip readDirectoryAsync when no local paths exist", async () => {
      const songs = [mockSong, { ...mockSong, id: "song-2" }];
      mockOfflineStorageService.getSongPathsBatch.mockResolvedValue(
        new Map([
          ["song-1", { localPath: null, originalPath: "https://remote/1.mp3" }],
          ["song-2", { localPath: null, originalPath: "https://remote/2.mp3" }],
        ]),
      );

      const tracks = await convertToTracks(songs);

      expect(mockOfflineStorageService.getSongPathsBatch).toHaveBeenCalledTimes(
        1,
      );
      expect(mockOfflineStorageService.getSongLocalPath).not.toHaveBeenCalled();
      expect(mockReadDirectoryAsync).not.toHaveBeenCalled();
      expect(mockGetInfoAsync).not.toHaveBeenCalled();
      expect(tracks[0].url).toBe("https://remote/1.mp3");
      expect(tracks[1].url).toBe("https://remote/2.mp3");
    });

    it("ダウンロード済み曲の検証に readDirectoryAsync 最大 2 回のみを使い、getInfoAsync を 0 回にする", async () => {
      const songs = [
        mockSong,
        { ...mockSong, id: "song-2", title: "Song 2" },
        { ...mockSong, id: "song-3", title: "Song 3" },
      ];
      mockOfflineStorageService.getSongPathsBatch.mockResolvedValue(
        new Map([
          [
            "song-1",
            {
              localPath: "/mock/doc/downloads/song-1.mp3",
              originalPath: "https://remote/1.mp3",
              localImagePath: "/mock/doc/downloads/images/song-1_artwork.jpg",
              originalImagePath: "https://remote/1.jpg",
            },
          ],
          [
            "song-2",
            {
              localPath: "/mock/doc/downloads/song-2.mp3",
              originalPath: "https://remote/2.mp3",
              localImagePath: "/mock/doc/downloads/images/song-2_artwork.jpg",
              originalImagePath: "https://remote/2.jpg",
            },
          ],
          [
            "song-3",
            {
              localPath: "/mock/doc/downloads/song-3.mp3",
              originalPath: "https://remote/3.mp3",
              localImagePath: "/mock/doc/downloads/images/song-3_artwork.jpg",
              originalImagePath: "https://remote/3.jpg",
            },
          ],
        ]),
      );
      mockReadDirectoryAsync.mockImplementation(async (dir) => {
        if (dir === "/mock/doc/downloads/") {
          return ["song-1.mp3", "song-2.mp3"]; // song-3.mp3 は欠損
        }
        if (dir === "/mock/doc/downloads/images/") {
          return ["song-1_artwork.jpg"]; // song-2_artwork.jpg は欠損
        }
        return [];
      });

      const tracks = await convertToTracks(songs);

      // readDirectoryAsync は downloads/ と downloads/images/ の 2 回のみ
      expect(mockReadDirectoryAsync).toHaveBeenCalledTimes(2);
      // 曲ごとの getInfoAsync は 0 回
      expect(mockGetInfoAsync).not.toHaveBeenCalled();

      // 存在するローカルパスがそのまま使われる
      expect(tracks[0].url).toBe("/mock/doc/downloads/song-1.mp3");
      expect(tracks[0].artworkUrl).toBe(
        "/mock/doc/downloads/images/song-1_artwork.jpg",
      );
      // 画像のみ欠損の song-2 はリモート画像へフォールバック
      expect(tracks[1].url).toBe("/mock/doc/downloads/song-2.mp3");
      expect(tracks[1].artworkUrl).toBe("https://remote/2.jpg");
      // 音声欠損の song-3 はリモートへフォールバックし、clearLocalPaths で非同期一括修復される
      expect(tracks[2].url).toBe("https://remote/3.mp3");
      expect(mockClearLocalPaths).toHaveBeenCalledTimes(1);
      expect(mockClearLocalPaths).toHaveBeenCalledWith(["song-3"]);
      expect(mockOfflineStorageService.deleteSong).not.toHaveBeenCalled();
    });
  });

  describe("getOfflineStorageService", () => {
    it("should create a new instance only once", () => {
      jest.restoreAllMocks();
      const first = utils.getOfflineStorageService();
      const second = utils.getOfflineStorageService();
      expect(first).toBe(second);
    });
  });
});
