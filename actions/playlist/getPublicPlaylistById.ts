import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import Song, { Playlist } from "@/types";
import { runQuery } from "@/lib/utils/supabaseQuery";

export interface PublicPlaylistDetail {
  playlist: Playlist;
  songs: Song[];
}

/**
 * 公開プレイリストとその楽曲を Supabase から直接取得する（SQLite には保存しない）。
 *
 * 他ユーザーの公開プレイリスト閲覧時に、ローカルDBを汚染せずに詳細を表示するためのフォールバック用 Action。
 */
const getPublicPlaylistById = async (
  playlistId: string,
): Promise<PublicPlaylistDetail | null> => {
  const playlist = await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlists)
        .select("*")
        .eq("id", playlistId)
        .eq("is_public", true)
        .maybeSingle(),
    { purpose: "read" },
  );

  if (!playlist) {
    return null;
  }

  const rows = await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlistSongs)
        .select("*, songs(*)")
        .eq("playlist_id", playlistId)
        .eq("song_type", "regular")
        .order("created_at", { ascending: false }),
    { purpose: "read" },
  );

  const songs: Song[] = ((rows as { songs?: Song | null }[]) || [])
    .map((row) => row.songs)
    .filter((song): song is Song => Boolean(song));

  return {
    playlist: playlist as Playlist,
    songs,
  };
};

export default getPublicPlaylistById;
