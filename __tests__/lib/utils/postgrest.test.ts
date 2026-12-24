import {
  escapeLikePattern,
  escapePostgrestOrValue,
} from "@/lib/utils/postgrest";

describe("postgrest utils", () => {
  describe("escapeLikePattern", () => {
    it("通常文字列はそのまま返す", () => {
      expect(escapeLikePattern("Hello World")).toBe("Hello World");
    });

    it("LIKE ワイルドカード (%, _) とバックスラッシュ (\\) をエスケープする", () => {
      expect(escapeLikePattern("50%_off\\test")).toBe("50\\%\\_off\\\\test");
    });
  });

  describe("escapePostgrestOrValue", () => {
    it("ワイルドカード・二重引用符・カンマ・括弧を安全にラップする", () => {
      expect(escapePostgrestOrValue('50%_a"b,c(d)')).toBe(
        '"%50\\%\\_a""b,c(d)%"',
      );
    });
  });
});
