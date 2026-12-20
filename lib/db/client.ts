import * as SQLite from "expo-sqlite";
import { drizzle } from "drizzle-orm/expo-sqlite";
import * as schema from "@/lib/db/schema";

// DB名（アプリ固有）
const DATABASE_NAME = "badwave.db";

// 接続初期化時に適用する PRAGMA（SyncProvider の並列同期と競合するため foreign_keys は有効化しない）
export const SQLITE_INIT_PRAGMAS = [
  "PRAGMA busy_timeout = 5000;",
  "PRAGMA journal_mode = WAL;",
  "PRAGMA synchronous = NORMAL;",
  "PRAGMA cache_size = -8000;",
  "PRAGMA temp_store = MEMORY;",
].join("\n");

// SQLite 接続を取得 (手動でのVACUUMなどに使うためexportもする)
export const expoDb = SQLite.openDatabaseSync(DATABASE_NAME);
expoDb.execSync(SQLITE_INIT_PRAGMAS);

// Drizzle クライアントをエクスポート
export const db = drizzle(expoDb, { schema });

// 型エクスポート（推論用）
export type Database = typeof db;
