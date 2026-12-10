import renamePlaylist from "@/actions/playlist/renamePlaylist";
import { mockFunctions } from "@/__mocks__/supabase";

// supabaseのモックを設定
jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/lib/db/client", () => ({
  db: {
    update: jest.fn(),
  },
}));
jest.mock("@/lib/db/schema", () => ({
  playlists: {
    id: "id",
    userId: "userId",
  },
}));
jest.mock("drizzle-orm", () => ({
  and: jest.fn((...conditions) => conditions),
  eq: jest.fn((field, value) => ({ field, value })),
}));

// モックのエイリアス
const { mockFrom, mockUpdate, mockMatch, mockSelect, mockEq, mockSingle } =
  mockFunctions;
const { db } = require("@/lib/db/client");
const mockWhere = jest.fn();
const mockSet = jest.fn(() => ({ where: mockWhere }));

describe("renamePlaylist", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSingle.mockResolvedValue({ data: { id: "p1" }, error: null });
    mockEq.mockReturnValue({ eq: mockEq, single: mockSingle });
    mockSelect.mockReturnValue({ eq: mockEq });
    mockMatch.mockResolvedValue({ data: null, error: null });
    mockUpdate.mockReturnValue({ match: mockMatch });
    mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate });
    db.update.mockReturnValue({ set: mockSet });
    mockWhere.mockResolvedValue(undefined);
  });

  it("正常にプレイリスト名を変更できる", async () => {
    await renamePlaylist("p1", "new title", "u1");

    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockUpdate).toHaveBeenCalledWith({ title: "new title" });
    expect(mockMatch).toHaveBeenCalledWith({ id: "p1", user_id: "u1" });
    expect(db.update).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith({ title: "new title" });
    expect(mockWhere).toHaveBeenCalled();
  });

  it("userId が空の場合は例外を投げる", async () => {
    await expect(renamePlaylist("p1", "new title", "")).rejects.toThrow();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("所有権がない場合は更新せず例外を投げる", async () => {
    mockSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "0 rows" },
    });

    await expect(renamePlaylist("p1", "new title", "attacker")).rejects.toThrow();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("タイトルが空なら例外を投げる", async () => {
    await expect(renamePlaylist("p1", "   ", "u1")).rejects.toThrow(
      "プレイリスト名を入力してください"
    );

    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("updateでエラーが発生したら例外を投げる", async () => {
    mockMatch.mockResolvedValueOnce({
      data: null,
      error: { message: "error" },
    });

    await expect(renamePlaylist("p1", "new title", "u1")).rejects.toThrow(
      "error"
    );
    expect(db.update).not.toHaveBeenCalled();
  });
});
