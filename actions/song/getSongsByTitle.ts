import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import {
  SUPABASE_LIST_LIMIT,
  SUPABASE_SONG_LIST_COLUMNS,
} from "@/lib/db/songColumns";
import Song from "@/types";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { escapeLikePattern } from "@/lib/utils/postgrest";

/**
 * タイトルで曲を検索する
 *
 * @param {string} title 曲のタイトル
 * @returns {Promise<Song[]>} 該当する曲の配列
 * @throws {Error} データベースクエリに失敗した場合
 *
 * @example
 * ```typescript
 * const songs = await getSongsByTitle('恋');
 * console.log(songs);
 * ```
 */
const getSongsByTitle = async (title: string): Promise<Song[]> => {
  const data = await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.songs)
        .select(SUPABASE_SONG_LIST_COLUMNS)
        .ilike("title", `%${escapeLikePattern(title)}%`)
        .order("created_at", { ascending: false })
        .limit(SUPABASE_LIST_LIMIT),
    { purpose: "read" },
  );

  return (data as unknown as Song[]) || [];
};

export default getSongsByTitle;
