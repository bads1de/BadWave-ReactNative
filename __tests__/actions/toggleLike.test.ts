import toggleLike from "@/actions/song/toggleLike";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/lib/db/client", () => {
  const mockDb: any = {
    query: {
      songs: {
        findFirst: jest.fn(),
      },
    },
    insert: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
    transaction: jest.fn((cb: (tx: any) => any) => {
      const res = cb(mockDb);
      if (res && typeof res.then === "function") {
        throw new Error("async transaction callback is not allowed");
      }
      return res;
    }),
  };
  return { db: mockDb };
});
jest.mock("@/lib/db/schema", () => ({
  likedSongs: {
    userId: "userId",
    songId: "songId",
  },
  songs: {
    id: "id",
    likeCount: "likeCount",
  },
}));
jest.mock("drizzle-orm", () => ({
  and: jest.fn((...conditions) => conditions),
  eq: jest.fn((field, value) => ({ field, value })),
  sql: jest.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings,
    values,
  })),
}));
jest.mock("@/lib/utils/retry", () => ({
  // 実装と同じく、result.error は例外化する
  withSupabaseRetry: jest.fn(async (fn: () => Promise<unknown>) => {
    const result = await fn();
    if (
      result !== null &&
      typeof result === "object" &&
      "error" in result &&
      (result as { error: unknown }).error
    ) {
      const err = (result as { error: { message?: string } }).error;
      throw new Error(err?.message ?? String(err));
    }
    return result;
  }),
}));

const { mockFrom, mockInsert, mockDelete, mockRpc } = mockFunctions;
const { db } = require("@/lib/db/client");

const songId = "song123";
const userId = "user456";

const mockSet = jest.fn();
const mockWhere = jest.fn();
const mockRun = jest.fn();
const mockFinalDeleteEq = jest.fn();
const mockDeleteEq = jest.fn();
const mockOnConflictDoNothing = jest.fn(() => ({ run: mockRun }));
const mockInsertValues = jest.fn(() => ({
  onConflictDoNothing: mockOnConflictDoNothing,
}));

beforeEach(() => {
  jest.clearAllMocks();

  // Supabase モック
  mockFrom.mockReturnValue({ insert: mockInsert, delete: mockDelete });
  mockDelete.mockReturnValue({ eq: mockDeleteEq });
  mockDeleteEq.mockReturnValue({ eq: mockFinalDeleteEq });
  mockFinalDeleteEq.mockResolvedValue({ data: null, error: null });
  mockRpc.mockResolvedValue({ data: null, error: null });

  // ローカルDB モック
  db.query.songs.findFirst.mockResolvedValue({ likeCount: 5 });
  mockSet.mockReturnValue({ where: mockWhere });
  mockWhere.mockReturnValue({ run: mockRun });
  mockRun.mockReturnValue({ changes: 1, lastInsertRowId: 0 });
  db.update.mockReturnValue({ set: mockSet });
  db.insert.mockReturnValue({ values: mockInsertValues });
  db.delete.mockReturnValue({ where: mockWhere });
});

describe("toggleLike", () => {
  it("いいねを追加すると Supabase / SQLite の両方に反映され、true を返す", async () => {
    mockInsert.mockResolvedValue({ data: null, error: null });

    const result = await toggleLike(songId, userId, false);

    expect(result).toBe(true);
    expect(mockFrom).toHaveBeenCalledWith("liked_songs_regular");
    expect(mockInsert).toHaveBeenCalledWith({
      user_id: userId,
      song_id: songId,
    });
    expect(mockRpc).toHaveBeenCalledWith("increment_like_count", {
      song_id: songId,
      increment_value: 1,
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalled();
    expect(mockOnConflictDoNothing).toHaveBeenCalled();
    expect(db.update).toHaveBeenCalled();
    expect(mockRun).toHaveBeenCalledTimes(2);
  });

  it("いいねを解除すると Supabase / SQLite の両方から削除され、false を返す", async () => {
    const result = await toggleLike(songId, userId, true);

    expect(result).toBe(false);
    expect(mockFrom).toHaveBeenCalledWith("liked_songs_regular");
    expect(mockDeleteEq).toHaveBeenCalledWith("user_id", userId);
    expect(mockFinalDeleteEq).toHaveBeenCalledWith("song_id", songId);
    expect(mockRpc).toHaveBeenCalledWith("increment_like_count", {
      song_id: songId,
      increment_value: -1,
    });
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalled();
    expect(db.update).toHaveBeenCalled();
    expect(mockRun).toHaveBeenCalledTimes(2);
  });

  it("いいね追加のトランザクション1件目 .run() 失敗時は update を呼ばず reject する", async () => {
    mockInsert.mockResolvedValue({ data: null, error: null });
    mockRun.mockImplementationOnce(() => {
      throw new Error("Local insert failed");
    });

    await expect(toggleLike(songId, userId, false)).rejects.toThrow(
      "Local insert failed"
    );
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(db.update).not.toHaveBeenCalled();
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it("いいね解除のトランザクション1件目 .run() 失敗時は update を呼ばず reject する", async () => {
    mockRun.mockImplementationOnce(() => {
      throw new Error("Local delete failed");
    });

    await expect(toggleLike(songId, userId, true)).rejects.toThrow(
      "Local delete failed"
    );
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(db.update).not.toHaveBeenCalled();
    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it("いいね追加時に Supabase エラーが発生した場合、reject する", async () => {
    mockInsert.mockResolvedValue({ data: null, error: { message: "Insert error" } });

    await expect(toggleLike(songId, userId, false)).rejects.toThrow(
      "Insert error"
    );
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("いいね解除時に Supabase エラーが発生した場合、reject する", async () => {
    mockFinalDeleteEq.mockResolvedValue({
      data: null,
      error: { message: "Delete error" },
    });

    await expect(toggleLike(songId, userId, true)).rejects.toThrow(
      "Delete error"
    );
    expect(db.delete).not.toHaveBeenCalled();
  });

  it("like_count RPC が未解決のままでも toggleLike は即座に完了する（非ブロッキング）", async () => {
    mockInsert.mockResolvedValue({ data: null, error: null });
    let resolveRpc!: (val: unknown) => void;
    mockRpc.mockReturnValueOnce(
      new Promise((res) => {
        resolveRpc = res;
      }),
    );

    const result = await toggleLike(songId, userId, false);

    expect(result).toBe(true);
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("increment_like_count", {
      song_id: songId,
      increment_value: 1,
    });

    resolveRpc({ data: null, error: null });
    await Promise.resolve();
  });

  it("like_count RPC が失敗しても toggleLike は成功し console.warn を記録する", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockInsert.mockResolvedValue({ data: null, error: null });
    mockRpc.mockRejectedValueOnce(new Error("RPC failed"));

    const result = await toggleLike(songId, userId, false);
    expect(result).toBe(true);

    // microtask フラッシュで非同期 catch 内の warn 記録を検証
    await new Promise((resolve) => setImmediate(resolve));
    expect(warnSpy).toHaveBeenCalledWith(
      "[Like] like_count RPC update failed:",
      expect.any(Error),
    );
    warnSpy.mockRestore();
  });

  it("ローカル db.transaction の .run() 失敗時は like_count RPC を呼ばない", async () => {
    mockInsert.mockResolvedValue({ data: null, error: null });
    mockRun.mockImplementationOnce(() => {
      throw new Error("Local tx failed");
    });

    await expect(toggleLike(songId, userId, false)).rejects.toThrow(
      "Local tx failed",
    );
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
