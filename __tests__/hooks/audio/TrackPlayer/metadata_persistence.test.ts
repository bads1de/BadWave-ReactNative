import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import Song from "@/types";
import {
  convertSongToTrack,
  getOfflineStorageService,
} from "@/hooks/audio/TrackPlayer/utils";

// 既存のモック設定
jest.mock("@/hooks/audio/TrackPlayer/utils", () => {
  const originalModule = jest.requireActual(
    "@/hooks/audio/TrackPlayer/utils",
  ) as Record<string, unknown>;
  return {
    ...originalModule,
    getOfflineStorageService: jest.fn(),
  };
});

describe("Metadata Persistence (Binder IPC optimization)", () => {
  const mockSong: Song = {
    id: "song-metadata-test",
    title: "Metadata Test Song",
    author: "Test Artist",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    lyrics: "Long lyrics text ".repeat(500),
    user_id: "user-123",
    created_at: "2023-01-01T00:00:00.000Z",
  };

  beforeEach(() => {
    (getOfflineStorageService as unknown as jest.Mock).mockReturnValue({
      // @ts-expect-error jest mock type limitation
      getSongLocalPath: jest.fn().mockResolvedValue(null),
    });
  });

  it("Android Binder 1MB 制限回避のため MediaItem.extras に originalSong を含めない", async () => {
    const track = await convertSongToTrack(mockSong);

    expect(track).toEqual({
      mediaId: mockSong.id,
      url: mockSong.song_path,
      title: mockSong.title,
      artist: mockSong.author,
      artworkUrl: mockSong.image_path,
    });
    expect(track).not.toHaveProperty("extras");
  });
});
