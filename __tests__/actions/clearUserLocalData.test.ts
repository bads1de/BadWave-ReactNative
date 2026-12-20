import { drizzle } from "drizzle-orm/expo-sqlite";
import * as schema from "@/lib/db/schema";

describe("clearUserLocalData", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  it("同期コールバックで 4 テーブルすべてを .delete().run() で削除する", async () => {
    const runMock = jest.fn();
    const deleteMock = jest.fn(() => ({ run: runMock }));
    const tx = { delete: deleteMock };
    const transactionMock = jest.fn((cb: (t: typeof tx) => unknown) => {
      const result = cb(tx);
      if (
        result !== null &&
        typeof result === "object" &&
        "then" in result &&
        typeof (result as PromiseLike<unknown>).then === "function"
      ) {
        throw new Error("async transaction callback is not allowed");
      }
      return result;
    });

    jest.doMock("@/lib/db/client", () => ({
      db: {
        transaction: transactionMock,
      },
    }));

    const { clearUserLocalData } = require("@/actions/auth/clearUserLocalData");
    const mockedSchema = require("@/lib/db/schema");

    await clearUserLocalData();

    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(deleteMock.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      mockedSchema.playlistSongs,
      mockedSchema.playlists,
      mockedSchema.likedSongs,
      mockedSchema.sectionCache,
    ]);
    expect(runMock).toHaveBeenCalledTimes(4);
  });

  it("途中エラー時は同期スローで後続削除を止め、Promise が reject する", async () => {
    const deletedTables: unknown[] = [];
    const deleteMock = jest.fn((table: unknown) => {
      deletedTables.push(table);
      return {
        run: jest.fn(() => {
          if (deletedTables.length === 2) {
            throw new Error("delete playlists failed");
          }
        }),
      };
    });
    const transactionMock = jest.fn(
      (cb: (t: { delete: typeof deleteMock }) => unknown) =>
        cb({ delete: deleteMock })
    );

    jest.doMock("@/lib/db/client", () => ({
      db: {
        transaction: transactionMock,
      },
    }));

    const { clearUserLocalData } = require("@/actions/auth/clearUserLocalData");
    await expect(clearUserLocalData()).rejects.toThrow("delete playlists failed");
    expect(deletedTables).toHaveLength(2);
  });

  describe("実 Drizzle ExpoSQLiteSession 結合検証", () => {
    function createFakeExpoDb(failOnSqlSubstring?: string) {
      const executedSql: string[] = [];
      const fakeDb = {
        prepareSync: jest.fn((sqlText: string) => ({
          executeSync: jest.fn(() => {
            executedSql.push(sqlText);
            if (
              failOnSqlSubstring &&
              sqlText.includes(failOnSqlSubstring)
            ) {
              throw new Error(`failed on ${sqlText}`);
            }
            return { changes: 1, lastInsertRowId: 0 };
          }),
          executeForRawResultSync: jest.fn(() => ({
            getAllSync: jest.fn(() => []),
          })),
        })),
      };
      return { fakeDb, executedSql };
    }

    it("正常時は begin -> 4 delete -> commit の順序で実行される", async () => {
      const { fakeDb, executedSql } = createFakeExpoDb();
      const realDb = drizzle(fakeDb as never, { schema });

      jest.doMock("@/lib/db/client", () => ({
        db: realDb,
      }));

      const { clearUserLocalData } = require("@/actions/auth/clearUserLocalData");
      await clearUserLocalData();

      expect(executedSql).toEqual([
        "begin",
        'delete from "playlist_songs"',
        'delete from "playlists"',
        'delete from "liked_songs"',
        'delete from "section_cache"',
        "commit",
      ]);
    });

    it("途中エラー時は commit されず rollback が呼ばれる", async () => {
      const { fakeDb, executedSql } = createFakeExpoDb('"playlists"');
      const realDb = drizzle(fakeDb as never, { schema });

      jest.doMock("@/lib/db/client", () => ({
        db: realDb,
      }));

      const { clearUserLocalData } = require("@/actions/auth/clearUserLocalData");
      await expect(clearUserLocalData()).rejects.toThrow(
        'failed on delete from "playlists"'
      );

      expect(executedSql).toEqual([
        "begin",
        'delete from "playlist_songs"',
        'delete from "playlists"',
        "rollback",
      ]);
    });
  });
});
