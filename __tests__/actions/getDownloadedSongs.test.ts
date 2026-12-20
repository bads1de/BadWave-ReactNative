import getDownloadedSongs from "@/actions/download/getDownloadedSongs";
import { db } from "@/lib/db/client";
import { SONG_LIST_COLUMNS } from "@/lib/db/songColumns";

jest.mock("@/lib/db/client", () => ({
  db: {
    select: jest.fn(),
  },
}));

jest.mock("@/lib/db/schema", () => ({
  songs: {
    id: "id",
    songPath: "songPath",
  },
}));

jest.mock("drizzle-orm", () => ({
  isNotNull: jest.fn((col) => ({ op: "isNotNull", col })),
}));

describe("getDownloadedSongs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("SONG_LIST_COLUMNS（lyrics 除外）で取得し、songPath が空の行を除いて Song に変換する", async () => {
    const mockRows = [
      {
        id: "s1",
        userId: "u1",
        title: "Downloaded Song",
        author: "Artist",
        songPath: "file:///downloads/s1.mp3",
        imagePath: "file:///downloads/s1.jpg",
        playCount: 3,
        likeCount: 1,
        createdAt: "2024-01-01",
      },
      {
        id: "s2",
        userId: "u1",
        title: "Empty Path",
        author: "Artist",
        songPath: "",
        createdAt: "2024-01-02",
      },
    ];

    const mockWhere = jest.fn().mockResolvedValue(mockRows);
    const mockFrom = jest.fn().mockReturnValue({ where: mockWhere });
    (db.select as jest.Mock).mockReturnValue({ from: mockFrom });

    const result = await getDownloadedSongs();

    expect(db.select).toHaveBeenCalledWith(SONG_LIST_COLUMNS);
    expect(Object.keys(SONG_LIST_COLUMNS)).not.toContain("lyrics");
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(
      expect.objectContaining({
        id: "s1",
        title: "Downloaded Song",
        song_path: "file:///downloads/s1.mp3",
        count: "3",
        like_count: "1",
      }),
    );
  });
});
