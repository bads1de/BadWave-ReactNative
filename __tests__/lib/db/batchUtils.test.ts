import {
  chunkArray,
  getStaleIds,
  yieldToEventLoop,
  SONG_UPSERT_CHUNK_SIZE,
  SPOTLIGHT_UPSERT_CHUNK_SIZE,
  PLAYLIST_UPSERT_CHUNK_SIZE,
  PLAYLIST_SONG_UPSERT_CHUNK_SIZE,
  LIKED_SONG_UPSERT_CHUNK_SIZE,
  DELETE_ID_CHUNK_SIZE,
} from "@/lib/db/batchUtils";

describe("batchUtils", () => {
  describe("chunk size constants", () => {
    it("旧 SQLite のバインド変数上限(999)を下回る安全サイズになっている", () => {
      expect(SONG_UPSERT_CHUNK_SIZE * 16).toBeLessThan(999);
      expect(SPOTLIGHT_UPSERT_CHUNK_SIZE * 8).toBeLessThan(999);
      expect(PLAYLIST_UPSERT_CHUNK_SIZE * 6).toBeLessThan(999);
      expect(PLAYLIST_SONG_UPSERT_CHUNK_SIZE * 4).toBeLessThan(999);
      expect(LIKED_SONG_UPSERT_CHUNK_SIZE * 3).toBeLessThan(999);
      expect(DELETE_ID_CHUNK_SIZE).toBe(500);
    });
  });

  describe("chunkArray", () => {
    it("空配列は空配列を返す", () => {
      expect(chunkArray([], 3)).toEqual([]);
    });

    it("チャンクサイズ未満は1チャンクで返す", () => {
      expect(chunkArray([1, 2], 5)).toEqual([[1, 2]]);
    });

    it("ちょうど割り切れる件数を分割する", () => {
      expect(chunkArray([1, 2, 3, 4], 2)).toEqual([
        [1, 2],
        [3, 4],
      ]);
    });

    it("余りがある件数を分割する", () => {
      expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    });

    it("0以下のチャンクサイズでは例外を投げる", () => {
      expect(() => chunkArray([1, 2], 0)).toThrow(RangeError);
      expect(() => chunkArray([1, 2], -1)).toThrow(RangeError);
    });
  });

  describe("getStaleIds", () => {
    it("ローカルのみに存在するIDを抽出する", () => {
      expect(
        getStaleIds(["a", "b", "c"], ["b", "d"])
      ).toEqual(["a", "c"]);
    });

    it("ローカルが空なら空配列を返す", () => {
      expect(getStaleIds([], ["a", "b"])).toEqual([]);
    });

    it("リモートが空なら全ローカルIDを返す", () => {
      expect(getStaleIds(["a", "b"], [])).toEqual(["a", "b"]);
    });

    it("完全一致なら空配列を返す", () => {
      expect(getStaleIds(["a", "b"], ["b", "a"])).toEqual([]);
    });

    it("ローカル重複IDは重複排除して返す", () => {
      expect(getStaleIds(["a", "b", "a", "c", "c"], ["b"])).toEqual(["a", "c"]);
    });
  });

  describe("yieldToEventLoop", () => {
    it("setTimeout(0) を経由して解決する Promise を返す", async () => {
      const setTimeoutSpy = jest.spyOn(global, "setTimeout");
      await yieldToEventLoop();
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 0);
      setTimeoutSpy.mockRestore();
    });
  });
});
