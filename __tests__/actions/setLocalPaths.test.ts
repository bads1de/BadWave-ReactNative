import setLocalPaths from "@/actions/download/setLocalPaths";
import { db } from "@/lib/db/client";
import Song from "@/types";

const mockRun = jest.fn();
const mockOnConflictDoNothing = jest.fn(() => ({ run: mockRun }));
const mockValues = jest.fn(() => ({
  onConflictDoNothing: mockOnConflictDoNothing,
}));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockWhere = jest.fn(() => ({ run: mockRun }));
const mockSet = jest.fn(() => ({ where: mockWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));

jest.mock("@/lib/db/client", () => ({
  db: {
    transaction: jest.fn((fn: (tx: unknown) => unknown) =>
      fn({
        update: (...args: unknown[]) => mockUpdate(...(args as [])),
        insert: (...args: unknown[]) => mockInsert(...(args as [])),
      }),
    ),
    update: (...args: unknown[]) => mockUpdate(...(args as [])),
    insert: (...args: unknown[]) => mockInsert(...(args as [])),
  },
}));

jest.mock("drizzle-orm", () => ({
  eq: jest.fn((col, val) => ({ col, val })),
  sql: jest.fn(() => "mock-sql"),
}));

const publicSong: Song = {
  id: "public-song-1",
  user_id: "other-user",
  title: "Public Track",
  author: "Other Artist",
  song_path: "https://example.com/public.mp3",
  image_path: "https://example.com/public.jpg",
  count: "10",
  like_count: "2",
  created_at: "2026-01-01T00:00:00.000Z",
};

describe("setLocalPaths", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("既存行がある場合は INSERT せず UPDATE のみで完了する", async () => {
    mockRun.mockReturnValueOnce({ changes: 1 });

    await setLocalPaths({
      songId: "existing-song",
      songPath: "/downloads/existing-song.mp3",
      imagePath: "/downloads/images/existing-song_artwork.jpg",
      song: publicSong,
    });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("0 件更新かつ song が未指定の場合は例外を投げてロールバックさせる", async () => {
    mockRun.mockReturnValueOnce({ changes: 0 });

    await expect(
      setLocalPaths({
        songId: "missing-song",
        songPath: "/downloads/missing-song.mp3",
        imagePath: null,
      }),
    ).rejects.toThrow("missing-song");

    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("0 件更新でも song が指定されている場合は曲行を作成してローカルパスを保存する", async () => {
    mockRun
      .mockReturnValueOnce({ changes: 0 }) // 初回 UPDATE: 未存在
      .mockReturnValueOnce({ changes: 1 }) // INSERT
      .mockReturnValueOnce({ changes: 1 }); // 再 UPDATE

    await setLocalPaths({
      songId: publicSong.id,
      songPath: "/downloads/public-song-1.mp3",
      imagePath: "/downloads/images/public-song-1_artwork.jpg",
      song: publicSong,
    });

    expect(mockInsert).toHaveBeenCalledTimes(1);
    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({
        id: publicSong.id,
        title: publicSong.title,
        originalSongPath: publicSong.song_path,
        originalImagePath: publicSong.image_path,
        songPath: "/downloads/public-song-1.mp3",
        imagePath: "/downloads/images/public-song-1_artwork.jpg",
      }),
    );
    expect(mockOnConflictDoNothing).toHaveBeenCalledTimes(1);
  });
});
