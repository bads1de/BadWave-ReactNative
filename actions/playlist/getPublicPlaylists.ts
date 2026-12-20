import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { SUPABASE_PLAYLIST_COLUMNS } from "@/lib/db/songColumns";
import { Playlist } from "@/types";
import { runQuery } from "@/lib/utils/supabaseQuery";

/**
 * 公開されているプレイリストを取得する
 *
 * @param {number} limit 取得する件数 (デフォルト20)
 * @returns {Promise<Playlist[]>} 公開プレイリストの配列
 * @throws {Error} データベースクエリに失敗した場合
 */
const getPublicPlaylists = async (limit: number = 20): Promise<Playlist[]> => {
  const data = await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlists)
        .select(SUPABASE_PLAYLIST_COLUMNS)
        .eq("is_public", true)
        .order("created_at", { ascending: false })
        .limit(limit),
    { purpose: "read" },
  );

  return (data as unknown as Playlist[]) || [];
};

export default getPublicPlaylists;
