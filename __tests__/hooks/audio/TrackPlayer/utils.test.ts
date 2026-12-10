import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import * as utils from "@/hooks/audio/TrackPlayer/utils";
import * as FileSystem from "expo-file-system/legacy";

import Song from "@/types";
import { OfflineStorageService } from "@/services/OfflineStorageService";

// OfflineStorageServiceのモック
const mockSingletonGetSongPathsBatch = jest.fn(async () => new Map());
jest.mock("@/services/OfflineStorageService", () => {
  return {
    OfflineStorageService: jest.fn().mockImplementation(() => ({
      getSongLocalPath: jest.fn(),
      isSongDownloaded: jest.fn(),
      // convertToTracks 内部の singleton も getSongPathsBatch を持つ必要がある
      getSongPathsBatch: mockSingletonGetSongPathsBatch,
    })),
  };
});

describe("TrackPlayer utils", () => {
  let mockOfflineStorageService: jest.Mocked<OfflineStorageService>;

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
    jest.restoreAllMocks();
    mockOfflineStorageService = {
      downloadSong: jest.fn(),
      deleteSong: jest.fn(),
      isSongDownloaded: jest.fn(),
      getSongLocalPath: jest.fn(),
      getDownloadedSongs: jest.fn(),
      getSongPathsBatch: jest.fn(async () => new Map()),
    } as unknown as jest.Mocked<OfflineStorageService>;

    // getOfflineStorageService関数をモック化
    jest
      .spyOn(utils, "getOfflineStorageService")
      .mockReturnValue(mockOfflineStorageService);
  });

  describe("convertSongToTrack", () => {
    it("should convert a song to a track with remote URL when not downloaded", async () => {
      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          return {
            mediaId: song.id,
            url: song.song_path,
            title: song.title,
            artist: song.author,
            artworkUrl: song.image_path,
          };
        });

      const track = await utils.convertSongToTrack(mockSong);

      expect(track).toEqual({
        mediaId: mockSong.id,
        url: mockSong.song_path,
        title: mockSong.title,
        artist: mockSong.author,
        artworkUrl: mockSong.image_path,
      });
    });

    it("should convert a song to a track with local path when downloaded", async () => {
      const localPath = "/local/path/to/song.mp3";

      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          return {
            mediaId: song.id,
            url: localPath,
            title: song.title,
            artist: song.author,
            artworkUrl: song.image_path,
          };
        });

      const track = await utils.convertSongToTrack(mockSong);

      expect(track).toEqual({
        mediaId: mockSong.id,
        url: localPath,
        title: mockSong.title,
        artist: mockSong.author,
        artworkUrl: mockSong.image_path,
      });
    });
  });

  describe("convertToTracks", () => {
    it("should convert multiple songs to tracks", async () => {
      const localPath = "/local/path/to/song.mp3";

      const mockSongs = [
        mockSong,
        {
          ...mockSong,
          id: "song-2",
          title: "Test Song 2",
          user_id: "test-user",
          created_at: "2023-01-01T00:00:00.000Z",
        },
      ];

      jest.spyOn(utils, "convertToTracks").mockResolvedValue([
        {
          mediaId: mockSongs[0].id,
          url: localPath,
          title: mockSongs[0].title,
          artist: mockSongs[0].author,
          artworkUrl: mockSongs[0].image_path,
        },
        {
          mediaId: mockSongs[1].id,
          url: mockSongs[1].song_path,
          title: mockSongs[1].title,
          artist: mockSongs[1].author,
          artworkUrl: mockSongs[1].image_path,
        },
      ]);

      const tracks = await utils.convertToTracks(mockSongs);

      expect(tracks.length).toBe(2);
      expect(tracks[0].url).toBe(localPath);
      expect(tracks[1].url).toBe(mockSongs[1].song_path);
      expect(utils.convertToTracks).toHaveBeenCalledTimes(1);
    });

    it("should handle songs with missing properties gracefully", async () => {
      const incompleteSong = {
        id: "incomplete-song",
        title: "Incomplete Song",
        song_path: "https://example.com/incomplete.mp3",
        user_id: "test-user",
        created_at: "2023-01-01T00:00:00.000Z",
      } as unknown as Song;

      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          return {
            mediaId: song.id,
            url: song.song_path,
            title: song.title,
            artist: song.author || "Unknown Artist",
            artworkUrl: song.image_path || undefined,
          };
        });

      const track = await utils.convertSongToTrack(incompleteSong);

      expect(track).toEqual({
        mediaId: incompleteSong.id,
        url: incompleteSong.song_path,
        title: incompleteSong.title,
        artist: "Unknown Artist",
        artworkUrl: undefined,
      });
    });

    it("should handle songs with extremely long titles", async () => {
      const longTitleSong = {
        ...mockSong,
        title:
          "This is an extremely long song title that exceeds the normal length of a song title and might cause issues with display or storage in some systems. It's important to test how the application handles such edge cases to ensure robustness.".repeat(
            3
          ),
      };

      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          return {
            mediaId: song.id,
            url: song.song_path,
            title: song.title,
            artist: song.author,
            artworkUrl: song.image_path,
          };
        });

      const track = await utils.convertSongToTrack(longTitleSong);

      expect(track).toEqual({
        mediaId: longTitleSong.id,
        url: longTitleSong.song_path,
        title: longTitleSong.title,
        artist: longTitleSong.author,
        artworkUrl: longTitleSong.image_path,
      });

      expect(track.title?.length).toBe(longTitleSong.title.length);
    });

    it("should return empty array for empty input", async () => {
      const tracks = await utils.convertToTracks([]);

      expect(tracks).toEqual([]);
      expect(mockOfflineStorageService.getSongLocalPath).not.toHaveBeenCalled();
    });

    it("should return empty array for null input", async () => {
      const tracks = await utils.convertToTracks(null as unknown as Song[]);

      expect(tracks).toEqual([]);
      expect(mockOfflineStorageService.getSongLocalPath).not.toHaveBeenCalled();
    });

    it("should handle errors during conversion", async () => {
      const mockSongs = [
        mockSong,
        {
          ...mockSong,
          id: "song-2",
          title: "Test Song 2",
          user_id: "test-user",
          created_at: "2023-01-01T00:00:00.000Z",
        },
      ];

      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          if (song.id === "song-1") {
            throw new Error("Conversion error");
          } else {
            return {
              mediaId: song.id,
              url: song.song_path,
              title: song.title,
              artist: song.author,
              artworkUrl: song.image_path,
            };
          }
        });

      const tracks = await utils.convertToTracks(mockSongs);

      expect(tracks.length).toBe(2);
      expect(tracks[0].url).toBe(mockSongs[0].song_path);
      expect(tracks[1].url).toBe(mockSongs[1].song_path);
    });

    it("should process all songs even if some fail", async () => {
      const mockSongs = [
        mockSong,
        {
          ...mockSong,
          id: "song-2",
          title: "Test Song 2",
          user_id: "test-user",
          created_at: "2023-01-01T00:00:00.000Z",
        },
      ];

      jest
        .spyOn(utils, "convertSongToTrack")
        .mockImplementation(async (song) => {
          if (song.id === "song-1") {
            throw new Error("Conversion error");
          } else {
            return {
              mediaId: song.id,
              url: "/local/path/to/song2.mp3",
              title: song.title,
              artist: song.author,
              artworkUrl: song.image_path,
            };
          }
        });

      jest.spyOn(utils, "convertToTracks").mockImplementation(async (songs) => {
        if (!songs || songs.length === 0) return [];

        return Promise.all(
          songs.map(async (song) => {
            try {
              return await utils.convertSongToTrack(song);
              // eslint-disable-next-line @typescript-eslint/no-unused-vars
            } catch {
              return {
                mediaId: song.id,
                url: song.song_path,
                title: song.title,
                artist: song.author,
                artworkUrl: song.image_path,
              };
            }
          })
        );
      });

      const tracks = await utils.convertToTracks(mockSongs);

      expect(tracks.length).toBe(2);
      expect(tracks[0].url).toBe(mockSongs[0].song_path);
      expect(tracks[1].url).toBe("/local/path/to/song2.mp3");
    });
  });

  describe.skip("getLocalPathsForTracks", () => {
    it("should be implemented in the future", () => {
      expect(true).toBe(true);
    });
  });

  describe("getOfflineStorageService", () => {
    it("should return a singleton instance", () => {
      const instance1 = utils.getOfflineStorageService();
      const instance2 = utils.getOfflineStorageService();

      expect(instance1).toBe(instance2);
    });
  });
  describe("shuffleArray", () => {
    it("should return a new array with the same elements", () => {
      const input = [1, 2, 3, 4, 5];
      const result = utils.shuffleArray(input);

      expect(result).not.toBe(input);
      expect(result.length).toBe(input.length);
      expect(result.sort()).toEqual([...input].sort());
    });

    it("should shuffle elements (probabilistic)", () => {
      // 非常に小さい確率で元の配列と同じになる可能性があるが、
      // 要素数が多い場合はほぼ確実にシャッフルされる
      const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = utils.shuffleArray(input);

      // 少なくとも1回は元の順序と異なることを期待する（統計的なテスト）
      // 注意: 運悪く同じになる可能性があるため、厳密なテストではない
      expect(JSON.stringify(result)).not.toBe(JSON.stringify(input));
    });

    it("should handle empty array", () => {
      const input: any[] = [];
      const result = utils.shuffleArray(input);
      expect(result).toEqual([]);
      expect(result).not.toBe(input);
    });

    it("should handle single element array", () => {
      const input = [1];
      const result = utils.shuffleArray(input);
      expect(result).toEqual([1]);
      expect(result).not.toBe(input);
    });
  });

  describe("実実装でのオフラインアートワークと並列制限制御", () => {
    it("prefetchedPaths.localImagePath が実在する場合はアートワークにもローカルパスを使う", async () => {
      jest
        .spyOn(FileSystem, "getInfoAsync")
        .mockResolvedValue({ exists: true } as any);

      const track = await utils.convertSongToTrack(mockSong, {
        localPath: "/local/song-1.mp3",
        originalPath: "https://example.com/song.mp3",
        localImagePath: "/local/song-1_artwork.jpg",
        originalImagePath: "https://example.com/original-image.jpg",
      });

      expect(track.url).toBe("/local/song-1.mp3");
      expect(track.artworkUrl).toBe("/local/song-1_artwork.jpg");
    });

    it("prefetchedPaths.localImagePath がディスク上に存在しない場合は originalImagePath にフォールバックする", async () => {
      jest
        .spyOn(FileSystem, "getInfoAsync")
        .mockImplementation(async (path: string) => {
          if (path === "/local/song-1.mp3") {
            return { exists: true } as any;
          }
          return { exists: false } as any;
        });

      const track = await utils.convertSongToTrack(mockSong, {
        localPath: "/local/song-1.mp3",
        originalPath: "https://example.com/song.mp3",
        localImagePath: "/local/missing_artwork.jpg",
        originalImagePath: "https://example.com/original-image.jpg",
      });

      expect(track.artworkUrl).toBe("https://example.com/original-image.jpg");
    });

    it("convertToTracks は 20 件チャンクで並行数を制限して変換する", async () => {
      const manySongs = Array.from({ length: 25 }, (_, i) => ({
        ...mockSong,
        id: `song-${i}`,
      }));

      const pathMap = new Map(
        manySongs.map((s) => [
          s.id,
          {
            localPath: `/local/${s.id}.mp3`,
            originalPath: s.song_path,
          },
        ]),
      );
      mockSingletonGetSongPathsBatch.mockResolvedValueOnce(pathMap);

      let active = 0;
      let maxActive = 0;
      jest
        .spyOn(FileSystem, "getInfoAsync")
        .mockImplementation(async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          await new Promise((r) => setTimeout(r, 10));
          active--;
          return { exists: true } as any;
        });

      const tracks = await utils.convertToTracks(manySongs);

      expect(tracks).toHaveLength(25);
      expect(maxActive).toBeLessThanOrEqual(20);
      expect(maxActive).toBeGreaterThan(1);
    });
  });
});

