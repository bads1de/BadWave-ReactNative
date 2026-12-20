describe("lib/db/client", () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it("badwave.db を開き、最適化 PRAGMA を適用し、foreign_keys は有効化しない", () => {
    const execSync = jest.fn();
    const openDatabaseSync = jest.fn(() => ({
      execSync,
      prepareSync: jest.fn(),
    }));
    const drizzle = jest.fn(() => ({}));

    jest.doMock("expo-sqlite", () => ({
      openDatabaseSync,
    }));
    jest.doMock("drizzle-orm/expo-sqlite", () => ({
      drizzle,
    }));

    jest.isolateModules(() => {
      const client = require("@/lib/db/client");

      expect(openDatabaseSync).toHaveBeenCalledWith("badwave.db");
      expect(execSync).toHaveBeenCalledTimes(1);

      const pragmaSql: string = execSync.mock.calls[0][0];
      expect(pragmaSql).toBe(client.SQLITE_INIT_PRAGMAS);

      // busy_timeout は先頭で設定する
      expect(pragmaSql.trimStart().startsWith("PRAGMA busy_timeout = 5000;")).toBe(
        true
      );
      expect(pragmaSql).toContain("PRAGMA journal_mode = WAL;");
      expect(pragmaSql).toContain("PRAGMA synchronous = NORMAL;");
      expect(pragmaSql).toContain("PRAGMA cache_size = -8000;");
      expect(pragmaSql).toContain("PRAGMA temp_store = MEMORY;");

      // SyncProvider の並列同期と競合するため foreign_keys は絶対に設定しない
      expect(pragmaSql.toLowerCase()).not.toContain("foreign_keys");
    });
  });
});
