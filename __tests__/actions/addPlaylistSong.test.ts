// 実際のコードをモックする
import addPlaylistSong from "@/actions/playlist/addPlaylistSong";
import getSongById from "@/actions/song/getSongById";
import updatePlaylistImage from "@/actions/playlist/updatePlaylistImage";
import { mockFunctions } from "@/__mocks__/supabase";

// supabaseのモックを設定
jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/lib/db/client", () => ({
  db: {
    insert: jest.fn(),
  },
}));
jest.mock("@/lib/db/schema", () => ({
  playlistSongs: "playlist_songs",
}));

// モックの設定
jest.mock("@/actions/song/getSongById");
jest.mock("@/actions/playlist/updatePlaylistImage");

// モックのエイリアス
const { mockFrom, mockInsert, mockSelect, mockEq, mockSingle } = mockFunctions;
const { db } = require("@/lib/db/client");
const mockLocalInsert = jest.fn();
const mockInsertSingle = jest.fn();
const mockInsertSelect = jest.fn(() => ({ single: mockInsertSingle }));

// テスト前にモックを設定
beforeEach(() => {
  jest.clearAllMocks();
  db.insert.mockReturnValue({ values: mockLocalInsert });
  mockLocalInsert.mockResolvedValue(undefined);
  // 所有権チェック (playlists select) は成功させる
  mockSingle.mockResolvedValue({ data: { id: "playlist123" }, error: null });
  mockEq.mockReturnValue({ eq: mockEq, single: mockSingle });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockInsertSingle.mockResolvedValue({
    data: { id: "server-row-1", created_at: "2025-01-01T00:00:00Z" },
    error: null,
  });
  mockInsert.mockReturnValue({ select: mockInsertSelect });
  mockFrom.mockReturnValue({ select: mockSelect, insert: mockInsert });
  (getSongById as jest.Mock).mockImplementation(async () => ({
    id: "s1",
    title: "Song1",
    image_path: "/test/image.jpg",
  }));
  (updatePlaylistImage as jest.Mock).mockImplementation(async () => {});
});

describe("addPlaylistSong", () => {
  const playlistId = "playlist123";
  const userId = "user456";
  const songId = "song789";

  it("正常に曲を追加し、画像も更新される", async () => {
    // テスト実行
    await addPlaylistSong({ playlistId, userId, songId });

    // 期待値を確認
    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockFrom).toHaveBeenCalledWith("playlist_songs");
    expect(mockInsert).toHaveBeenCalledWith({
      playlist_id: playlistId,
      user_id: userId,
      song_id: songId,
      song_type: "regular",
    });
    expect(db.insert).toHaveBeenCalledWith("playlist_songs");
    expect(mockLocalInsert).toHaveBeenCalledWith({
      id: "server-row-1",
      playlistId,
      songId,
      addedAt: "2025-01-01T00:00:00Z",
    });
    expect(getSongById).toHaveBeenCalledWith(songId);
    expect(updatePlaylistImage).toHaveBeenCalledWith(
      playlistId,
      "/test/image.jpg",
      userId
    );
  });

  it("他人のプレイリストには追加できない", async () => {
    mockSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "0 rows" },
    });

    await expect(
      addPlaylistSong({ playlistId, userId: "attacker", songId })
    ).rejects.toThrow();
    expect(mockInsert).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("曲追加時にエラーが発生した場合", async () => {
    // モックを設定
    mockInsertSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "DB error" },
    });

    // テスト実行と期待値を確認
    await expect(
      addPlaylistSong({ playlistId, userId, songId })
    ).rejects.toThrow("DB error");
  });

  it("サムネイル更新に失敗しても曲追加自体は成功する", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    (updatePlaylistImage as jest.Mock).mockRejectedValueOnce(
      new Error("Image update failed"),
    );

    const res = await addPlaylistSong({ playlistId, userId, songId });

    expect(res.playlistId).toBe(playlistId);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("曲に画像がない場合", async () => {
    // モックを設定
    (getSongById as jest.Mock).mockImplementationOnce(async () => ({
      id: "s1",
      title: "Song1",
      image_path: null,
    }));

    // テスト実行
    await addPlaylistSong({ playlistId, userId, songId });

    // 期待値を確認
    expect(getSongById).toHaveBeenCalledWith(songId);
    expect(updatePlaylistImage).not.toHaveBeenCalled();
  });
});
