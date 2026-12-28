import { fetchAllRows, MAX_SUPABASE_PAGES } from "@/lib/utils/fetchAllRows";

jest.mock("@/lib/utils/supabaseQuery", () => ({
  runQuery: jest.fn(async (fn: () => Promise<{ data: unknown[] | null; error: { message: string } | null }>) => {
    const result = await fn();
    if (result.error) {
      throw new Error(result.error.message);
    }
    return result.data;
  }),
}));

const { runQuery } = require("@/lib/utils/supabaseQuery");

describe("fetchAllRows", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("max-rows を避けるため range を進めて全ページを取得する", async () => {
    const rows = ["a", "b", "c", "d", "e"];
    const ranges: Array<[number, number]> = [];

    const result = await fetchAllRows(
      async (from, to) => {
        ranges.push([from, to]);
        return { data: rows.slice(from, to + 1), error: null };
      },
      { pageSize: 2 },
    );

    expect(result).toEqual(rows);
    expect(ranges).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
      [5, 6],
    ]);
  });

  it("サーバー側 max-rows が pageSize より小さくても取得済み件数だけ進めて欠落しない", async () => {
    const rows = ["a", "b", "c", "d", "e"];
    const serverCap = 2;

    const result = await fetchAllRows(
      async (from) => ({
        data: rows.slice(from, from + serverCap),
        error: null,
      }),
      { pageSize: 100 },
    );

    expect(result).toEqual(rows);
  });

  it("error なしで data:null が返った場合も空配列と誤認せず throw する", async () => {
    await expect(
      fetchAllRows(async () => ({
        data: null,
        error: null,
      })),
    ).rejects.toThrow("Supabase returned null data");
  });

  it("ページ取得中に abort された場合は後続ページを取得しない", async () => {
    const controller = new AbortController();
    const createPageQuery = jest.fn(async () => {
      controller.abort();
      return { data: ["a"], error: null };
    });

    await expect(
      fetchAllRows(createPageQuery, { pageSize: 1, signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(createPageQuery).toHaveBeenCalledTimes(1);
  });

  it("途中ページで失敗した場合は部分結果を返さず reject する", async () => {
    let calls = 0;
    await expect(
      fetchAllRows(async (from, to) => {
        calls++;
        if (from === 0) {
          return { data: ["a"], error: null };
        }
        return { data: null, error: { message: "second page failed" } };
      }, { pageSize: 1 }),
    ).rejects.toThrow("second page failed");
    expect(calls).toBe(2);
  });

  it("ページサイズが不正な場合は例外にする", async () => {
    await expect(fetchAllRows(async () => ({ data: [], error: null }), { pageSize: 0 }))
      .rejects.toThrow(RangeError);
  });

  it("エラー時は throw し、部分結果のまま削除処理へ進ませない", async () => {
    await expect(
      fetchAllRows(async () => ({
        data: [],
        error: { message: "page failed" },
      })),
    ).rejects.toThrow("page failed");
    expect(runQuery).toHaveBeenCalled();
  });

  it("ページ上限を超えた場合は不完全な結果を返さずエラーにする", async () => {
    let calls = 0;
    await expect(
      fetchAllRows(
        async (from, to) => {
          calls++;
          return { data: ["x"], error: null };
        },
        { pageSize: 1 },
      ),
    ).rejects.toThrow(/Pagination exceeded/);
    expect(calls).toBe(MAX_SUPABASE_PAGES);
  });
});
