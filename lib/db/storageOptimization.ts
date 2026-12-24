import { storage } from "@/lib/storage/mmkv-storage";
import { expoDb } from "@/lib/db/client";

export const SQLITE_VACUUM_STORAGE_KEY = "@last_sqlite_vacuum_at";
export const SQLITE_VACUUM_INTERVAL_MS = 1000 * 60 * 60 * 24 * 7;
export const STORAGE_OPTIMIZATION_DELAY_MS = 15000;

/**
 * バックグラウンドでの SQLite 最適化処理。
 * DB マイグレーション完了後かつ同期アイドル時にのみ呼び出す。
 */
export async function runSqliteStorageOptimization(): Promise<void> {
  try {
    const lastVacuumStr = storage.getString(SQLITE_VACUUM_STORAGE_KEY);
    const lastVacuumAt = lastVacuumStr ? Number(lastVacuumStr) : 0;
    const now = Date.now();
    const shouldVacuum =
      !Number.isFinite(lastVacuumAt) ||
      lastVacuumAt <= 0 ||
      now - lastVacuumAt >= SQLITE_VACUUM_INTERVAL_MS;

    if (shouldVacuum) {
      await expoDb.execAsync("VACUUM;");
      storage.set(SQLITE_VACUUM_STORAGE_KEY, String(now));
      console.log("[Storage Optimization]: SQLite VACUUM completed.");
    } else {
      await expoDb.execAsync("PRAGMA optimize;");
    }
  } catch (e) {
    console.error("[Storage Optimization Failed]:", e);
  }
}
