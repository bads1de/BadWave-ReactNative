import addPlaylistSong from "@/actions/playlist/addPlaylistSong";
import updatePlaylistImage from "@/actions/playlist/updatePlaylistImage";
import { assertPlaylistOwnership } from "@/actions/playlist/assertPlaylistOwnership";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/lib/db/client", () => ({
  db: {
    insert: jest.fn(),
    select: jest.fn(),
  },
}));
jest.mock("@/lib/db/schema", () => ({
  playlistSongs: "playlist_songs",
  songs: {
    id: "id",
    originalImagePath: "originalImagePath",
  },
}));
jest.mock("drizzle-orm", () => ({
  eq: jest.fn((field, value) => ({ op: "eq", field, value })),
}));
jest.mock("@/actions/playlist/assertPlaylistOwnership", () => ({
  assertPlaylistOwnership: jest.fn(),
}));
jest.mock("@/actions/playlist/updatePlaylistImage");

const { mockFrom, mockInsert, mockSelect, mockEq, mockMaybeSingle } =
  mockFunctions;
const { db } = require("@/lib/db/client");
const mockLocalInsert = jest.fn();
const mockOnConflictDoNothing = jest.fn();
const mockInsertSingle = jest.fn();
const mockInsertSelect = jest.fn(() => ({ single: mockInsertSingle }));
const mockLocalLimit = jest.fn();
const mockLocalWhere = jest.fn(() => ({ limit: mockLocalLimit }));
const mockLocalFrom = jest.fn(() => ({ where: mockLocalWhere }));

beforeEach(() => {
  jest.clearAllMocks();
  db.insert.mockReturnValue({ values: mockLocalInsert });
  mockOnConflictDoNothing.mockResolvedValue(undefined);
  mockLocalInsert.mockReturnValue({
    onConflictDoNothing: mockOnConflictDoNothing,
  });
  db.select.mockReturnValue({ from: mockLocalFrom });
  mockLocalLimit.mockResolvedValue([]);
  (assertPlaylistOwnership as jest.Mock).mockResolvedValue({
    id: "playlist123",
    image_path: null,
  });
  mockMaybeSingle.mockResolvedValue({ data: null, error: null });
  mockEq.mockReturnValue({ eq: mockEq, maybeSingle: mockMaybeSingle });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockInsertSingle.mockResolvedValue({
    data: { id: "server-row-1", created_at: "2025-01-01T00:00:00Z" },
    error: null,
  });
  mockInsert.mockReturnValue({ select: mockInsertSelect });
  mockFrom.mockReturnValue({ select: mockSelect, insert: mockInsert });
  (updatePlaylistImage as jest.Mock).mockResolvedValue(undefined);
});

describe("addPlaylistSong", () => {
  const playlistId = "playlist123";
  const userId = "user456";
  const songId = "song789";

  it("既にプレイリストに image_path がある場合、所有権チェック+INSERT の2往復のみで完了する", async () => {
    (assertPlaylistOwnership as jest.Mock).mockResolvedValueOnce({
      id: playlistId,
      image_path: "https://cdn.example.com/existing.jpg",
    });

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(assertPlaylistOwnership).toHaveBeenCalledWith(playlistId, userId);
    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(mockFrom).toHaveBeenCalledWith("playlist_songs");
    expect(db.insert).toHaveBeenCalledWith("playlist_songs");
    expect(mockLocalInsert).toHaveBeenCalledWith({
      id: "server-row-1",
      playlistId,
      songId,
      addedAt: "2025-01-01T00:00:00Z",
    });
    expect(mockOnConflictDoNothing).toHaveBeenCalledTimes(1);
    expect(db.select).not.toHaveBeenCalled();
    expect(updatePlaylistImage).not.toHaveBeenCalled();
    expect(res).toEqual({ playlistId, imagePath: null });
  });

  it("image_path が未設定でローカル SQLite に originalImagePath がある場合、Supabase songs を参照せず skipOwnershipCheck で更新する", async () => {
    mockLocalLimit.mockResolvedValueOnce([
      { originalImagePath: "https://cdn.example.com/remote-song.jpg" },
    ]);

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(db.select).toHaveBeenCalledWith({
      originalImagePath: "originalImagePath",
    });
    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(mockFrom).toHaveBeenCalledWith("playlist_songs");
    expect(updatePlaylistImage).toHaveBeenCalledWith(
      playlistId,
      "https://cdn.example.com/remote-song.jpg",
      userId,
      { skipOwnershipCheck: true },
    );
    expect(res).toEqual({
      playlistId,
      imagePath: "https://cdn.example.com/remote-song.jpg",
    });
  });

  it("image_path が未設定でローカル SQLite に曲がない場合、Supabase songs から image_path のみ取得して更新する", async () => {
    mockLocalLimit.mockResolvedValueOnce([]);
    mockMaybeSingle.mockResolvedValueOnce({
      data: { image_path: "https://cdn.example.com/fallback.jpg" },
      error: null,
    });

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(mockFrom).toHaveBeenCalledWith("songs");
    expect(mockSelect).toHaveBeenCalledWith("image_path");
    expect(mockEq).toHaveBeenCalledWith("id", songId);
    expect(updatePlaylistImage).toHaveBeenCalledWith(
      playlistId,
      "https://cdn.example.com/fallback.jpg",
      userId,
      { skipOwnershipCheck: true },
    );
    expect(res).toEqual({
      playlistId,
      imagePath: "https://cdn.example.com/fallback.jpg",
    });
  });

  it("他人のプレイリストには追加できない", async () => {
    (assertPlaylistOwnership as jest.Mock).mockRejectedValueOnce(
      new Error("Forbidden"),
    );

    await expect(
      addPlaylistSong({ playlistId, userId: "attacker", songId }),
    ).rejects.toThrow("Forbidden");
    expect(mockInsert).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("曲追加時にエラーが発生した場合", async () => {
    mockInsertSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "DB error" },
    });

    await expect(
      addPlaylistSong({ playlistId, userId, songId }),
    ).rejects.toThrow("DB error");
  });

  it("サムネイル更新に失敗しても曲追加自体は成功する", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockLocalLimit.mockResolvedValueOnce([
      { originalImagePath: "https://cdn.example.com/song.jpg" },
    ]);
    (updatePlaylistImage as jest.Mock).mockRejectedValueOnce(
      new Error("Image update failed"),
    );

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(res.playlistId).toBe(playlistId);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("曲に画像がない場合、updatePlaylistImage を呼ばない", async () => {
    mockLocalLimit.mockResolvedValueOnce([{ originalImagePath: null }]);
    mockMaybeSingle.mockResolvedValueOnce({
      data: { image_path: null },
      error: null,
    });

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(updatePlaylistImage).not.toHaveBeenCalled();
    expect(res).toEqual({ playlistId, imagePath: null });
  });
});
