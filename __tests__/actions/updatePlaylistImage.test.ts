import updatePlaylistImage from "@/actions/playlist/updatePlaylistImage";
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
    imagePath: "imagePath",
  },
}));
jest.mock("drizzle-orm", () => ({
  eq: jest.fn((field, value) => ({ op: "eq", field, value })),
  and: jest.fn((...conditions) => ({ op: "and", conditions })),
  isNull: jest.fn((field) => ({ op: "isNull", field })),
}));

// モックのエイリアス
const { mockFrom, mockSelect, mockUpdate, mockEq, mockIs, mockSingle } =
  mockFunctions;
const { db } = require("@/lib/db/client");
const { isNull } = require("drizzle-orm");
const mockWhere = jest.fn();
const mockSet = jest.fn(() => ({ where: mockWhere }));
const mockUpdateSelect = jest.fn();

// テスト前にモックを設定
beforeEach(() => {
  jest.clearAllMocks();
  db.update.mockReturnValue({ set: mockSet });
  mockWhere.mockResolvedValue(undefined);
  mockUpdateSelect.mockResolvedValue({ data: [{ id: "p1" }], error: null });
  mockIs.mockReturnValue({ select: mockUpdateSelect });
  mockEq.mockReturnValue({ eq: mockEq, is: mockIs, single: mockSingle });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockUpdate.mockReturnValue({ eq: mockEq });
  mockFrom.mockReturnValue({ select: mockSelect, update: mockUpdate });
});

describe("updatePlaylistImage", () => {
  it("正常に画像を更新できる（条件付き UPDATE + ローカル SQLite isNull 条件付き）", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { image_path: null },
      error: null,
    });

    await updatePlaylistImage("p1", "img.jpg", "u1");

    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockSelect).toHaveBeenCalledWith("image_path");
    expect(mockEq).toHaveBeenCalledWith("id", "p1");
    expect(mockEq).toHaveBeenCalledWith("user_id", "u1");
    expect(mockUpdate).toHaveBeenCalledWith({ image_path: "img.jpg" });
    expect(mockIs).toHaveBeenCalledWith("image_path", null);
    expect(mockUpdateSelect).toHaveBeenCalledWith("id");
    expect(db.update).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith({ imagePath: "img.jpg" });
    expect(isNull).toHaveBeenCalledWith("imagePath");
    expect(mockWhere).toHaveBeenCalled();
  });

  it("userIdがない場合はエラーをスローする", async () => {
    await expect(
      updatePlaylistImage("p1", "img.jpg", undefined as unknown as string),
    ).rejects.toThrow("ユーザーIDが必要です");
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("他人のプレイリストの場合は更新せずエラーをスローする", async () => {
    mockSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "0 rows" },
    });

    await expect(
      updatePlaylistImage("p1", "img.jpg", "attacker"),
    ).rejects.toThrow();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("エラーが発生した場合", async () => {
    mockSingle.mockResolvedValueOnce({
      data: null,
      error: { message: "error" },
    });

    await expect(updatePlaylistImage("p1", "img.jpg", "u1")).rejects.toThrow(
      "error",
    );
    expect(db.update).not.toHaveBeenCalled();
  });

  it("既に画像が設定されている場合は更新しない", async () => {
    mockSingle.mockResolvedValueOnce({
      data: { image_path: "existing.jpg" },
      error: null,
    });

    await updatePlaylistImage("p1", "img.jpg", "u1");

    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockSelect).toHaveBeenCalledWith("image_path");
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it("skipOwnershipCheck=true のときは事前 SELECT を省き条件付き UPDATE 1往復のみで更新する", async () => {
    await updatePlaylistImage("p1", "img.jpg", "u1", {
      skipOwnershipCheck: true,
    });

    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(mockSelect).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({ image_path: "img.jpg" });
    expect(mockIs).toHaveBeenCalledWith("image_path", null);
    expect(mockUpdateSelect).toHaveBeenCalledTimes(1);
    expect(mockUpdateSelect).toHaveBeenCalledWith("id");
    expect(db.update).toHaveBeenCalled();
    expect(mockSet).toHaveBeenCalledWith({ imagePath: "img.jpg" });
  });

  it("skipOwnershipCheck=true で競合により UPDATE が0行を返した場合はローカル SQLite を更新しない", async () => {
    mockUpdateSelect.mockResolvedValueOnce({ data: [], error: null });

    await updatePlaylistImage("p1", "img.jpg", "u1", {
      skipOwnershipCheck: true,
    });

    expect(mockUpdate).toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });
});
