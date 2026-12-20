import getSongPlaylistStatus from "@/actions/playlist/getSongPlaylistStatus";
import { db } from "@/lib/db/client";

jest.mock("@/lib/db/client", () => ({
  db: {
    select: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  playlists: {
    id: "playlists.id",
    userId: "playlists.userId",
  },
  playlistSongs: {
    playlistId: "playlistSongs.playlistId",
    songId: "playlistSongs.songId",
  },
}));

jest.mock("drizzle-orm", () => ({
  eq: jest.fn((col, val) => ({ col, val })),
  and: jest.fn((...conds) => ({ conds })),
}));

describe("getSongPlaylistStatus (SQLite local-first)", () => {
  const songId = "song-123";
  const userId = "user-456";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  const setupSelectChain = (resolvedRows: { playlistId: string }[]) => {
    const mockWhere = jest.fn().mockResolvedValue(resolvedRows);
    const mockInnerJoin = jest.fn().mockReturnValue({ where: mockWhere });
    const mockFrom = jest.fn().mockReturnValue({ innerJoin: mockInnerJoin });
    (db.select as jest.Mock).mockReturnValue({ from: mockFrom });
    return { mockFrom, mockInnerJoin, mockWhere };
  };

  it("SQLite の playlist_songs × playlists JOIN からプレイリストID配列を重複排除して返す", async () => {
    const { mockFrom, mockInnerJoin, mockWhere } = setupSelectChain([
      { playlistId: "p1" },
      { playlistId: "p2" },
      { playlistId: "p1" },
    ]);

    const result = await getSongPlaylistStatus(songId, userId);

    expect(result).toEqual(["p1", "p2"]);
    expect(db.select).toHaveBeenCalledWith({
      playlistId: "playlistSongs.playlistId",
    });
    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(mockInnerJoin).toHaveBeenCalledTimes(1);
    expect(mockWhere).toHaveBeenCalledTimes(1);
  });

  it("songId または userId が空の場合は DB を呼ばず空配列を返す", async () => {
    expect(await getSongPlaylistStatus("", userId)).toEqual([]);
    expect(await getSongPlaylistStatus(songId, "")).toEqual([]);
    expect(db.select).not.toHaveBeenCalled();
  });

  it("SQLite エラー発生時は throw せず空配列を返す", async () => {
    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const mockWhere = jest.fn().mockRejectedValue(new Error("SQLite error"));
    const mockInnerJoin = jest.fn().mockReturnValue({ where: mockWhere });
    const mockFrom = jest.fn().mockReturnValue({ innerJoin: mockInnerJoin });
    (db.select as jest.Mock).mockReturnValue({ from: mockFrom });

    const result = await getSongPlaylistStatus(songId, userId);

    expect(result).toEqual([]);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
