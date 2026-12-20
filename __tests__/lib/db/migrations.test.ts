import fs from "fs";
import path from "path";

const DRIZZLE_DIR = path.resolve(__dirname, "../../../drizzle");

describe("drizzle migrations", () => {
  it("journal の全エントリに対応する SQL ファイルと migrations.js の import/export が存在する", () => {
    const journalPath = path.join(DRIZZLE_DIR, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    const migrationsJs = fs.readFileSync(
      path.join(DRIZZLE_DIR, "migrations.js"),
      "utf8",
    );

    expect(journal.entries.length).toBeGreaterThanOrEqual(5);

    for (const entry of journal.entries) {
      const sqlFile = `${entry.tag}.sql`;
      expect(fs.existsSync(path.join(DRIZZLE_DIR, sqlFile))).toBe(true);
      expect(migrationsJs).toContain(`./${sqlFile}`);
      const alias = `m${String(entry.idx).padStart(4, "0")}`;
      expect(migrationsJs).toContain(`import ${alias} from './${sqlFile}'`);
      expect(migrationsJs).toMatch(new RegExp(`\\b${alias}\\b`));
    }
  });

  it("0004_add_missing_indexes.sql が3本の CREATE INDEX（うち1本は部分インデックス）のみを含む", () => {
    const sqlContent = fs.readFileSync(
      path.join(DRIZZLE_DIR, "0004_add_missing_indexes.sql"),
      "utf8",
    );
    const statements = sqlContent
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);

    expect(statements).toHaveLength(3);
    expect(statements).toEqual(
      expect.arrayContaining([
        "CREATE INDEX `playlists_user_id_idx` ON `playlists` (`user_id`);",
        'CREATE INDEX `songs_downloaded_idx` ON `songs` (`song_path`) WHERE "songs"."song_path" IS NOT NULL;',
        "CREATE INDEX `spotlights_created_at_idx` ON `spotlights` (`created_at`);",
      ]),
    );
    expect(sqlContent.toUpperCase()).not.toContain("DROP ");
    expect(sqlContent.toUpperCase()).not.toContain("ALTER ");
  });
});
