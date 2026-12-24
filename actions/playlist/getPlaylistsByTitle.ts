import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import {
  SUPABASE_LIST_LIMIT,
  SUPABASE_PLAYLIST_COLUMNS,
} from "@/lib/db/songColumns";
import { Playlist } from "@/types";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { escapeLikePattern } from "@/lib/utils/postgrest";

/**
 * タイトルでパブリックプレイリストを検索する
 * @param {string} title - 検索するタイトル
 * @returns {Promise<Playlist[]>} プレイリストの配列
 * @throws {Error} データベースクエリに失敗した場合
 */
const getPlaylistsByTitle = async (title: string): Promise<Playlist[]> => {
  const data = await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlists)
        .select(SUPABASE_PLAYLIST_COLUMNS)
        .eq("is_public", true)
        .ilike("title", `%${escapeLikePattern(title)}%`)
        .order("created_at", { ascending: false })
        .limit(SUPABASE_LIST_LIMIT),
    { purpose: "read" },
  );

  return (data as unknown as Playlist[]) || [];
};

export default getPlaylistsByTitle;
