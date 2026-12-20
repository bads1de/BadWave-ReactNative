import { eq, getTableColumns } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/sqlite-core";
import { likedSongs, songs } from "@/lib/db/schema";
import {
  SONG_LIST_COLUMNS,
  SUPABASE_LIST_LIMIT,
  SUPABASE_PLAYLIST_COLUMNS,
  SUPABASE_SONG_LIST_COLUMNS,
} from "@/lib/db/songColumns";

describe("lib/db/songColumns", () => {
  it("SONG_LIST_COLUMNS は lyrics を含まず、songs の残り17カラムを完全一致で含む", () => {
    const allColumns = Object.keys(getTableColumns(songs)).sort();
    const expectedColumns = allColumns.filter((col) => col !== "lyrics");
    const actualColumns = Object.keys(SONG_LIST_COLUMNS).sort();

    expect(expectedColumns).toHaveLength(17);
    expect(actualColumns).not.toContain("lyrics");
    expect(actualColumns).toEqual(expectedColumns);
  });

  it("SUPABASE_SONG_LIST_COLUMNS は11カラムを含み、lyrics と duration を含まない", () => {
    const columns = SUPABASE_SONG_LIST_COLUMNS.split(",").map((c) => c.trim());

    expect(columns).toEqual([
      "id",
      "user_id",
      "title",
      "author",
      "song_path",
      "image_path",
      "video_path",
      "genre",
      "count",
      "like_count",
      "created_at",
    ]);
    expect(columns).not.toContain("lyrics");
    expect(columns).not.toContain("duration");
  });

  it("SUPABASE_PLAYLIST_COLUMNS は user_name を含む7カラムを定義する", () => {
    const columns = SUPABASE_PLAYLIST_COLUMNS.split(",").map((c) => c.trim());

    expect(columns).toEqual([
      "id",
      "user_id",
      "title",
      "image_path",
      "is_public",
      "created_at",
      "user_name",
    ]);
  });

  it("SUPABASE_LIST_LIMIT は 50 である", () => {
    expect(SUPABASE_LIST_LIMIT).toBe(50);
  });

  it("Drizzle QueryBuilder の単体 SELECT / JOIN SELECT SQL に lyrics が含まれない", () => {
    const qb = new QueryBuilder();

    const flatSql = qb.select(SONG_LIST_COLUMNS).from(songs).toSQL().sql;
    expect(flatSql).not.toContain('"lyrics"');
    expect(flatSql).toContain('"id"');
    expect(flatSql).toContain('"original_song_path"');

    const joinSql = qb
      .select({
        likedAt: likedSongs.likedAt,
        song: SONG_LIST_COLUMNS,
      })
      .from(likedSongs)
      .innerJoin(songs, eq(likedSongs.songId, songs.id))
      .toSQL().sql;

    expect(joinSql).not.toContain('"lyrics"');
    expect(joinSql).toContain('"liked_songs"."liked_at"');
    expect(joinSql).toContain('"songs"."id"');
  });
});
