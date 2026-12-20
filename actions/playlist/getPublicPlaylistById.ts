import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import {
  SUPABASE_PLAYLIST_COLUMNS,
  SUPABASE_SONG_LIST_COLUMNS,
} from "@/lib/db/songColumns";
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
 * 2クエリを並列発行し、楽曲からは長文の lyrics を除外する。
 */
const getPublicPlaylistById = async (
  playlistId: string,
): Promise<PublicPlaylistDetail | null> => {
  const [playlist, rows] = await Promise.all([
    runQuery(
      async () =>
        supabase
          .from(SUPABASE_TABLES.playlists)
          .select(SUPABASE_PLAYLIST_COLUMNS)
          .eq("id", playlistId)
          .eq("is_public", true)
          .maybeSingle(),
      { purpose: "read" },
    ),
    runQuery(
      async () =>
        supabase
          .from(SUPABASE_TABLES.playlistSongs)
          .select(`songs(${SUPABASE_SONG_LIST_COLUMNS})`)
          .eq("playlist_id", playlistId)
          .eq("song_type", "regular")
          .order("created_at", { ascending: false }),
      { purpose: "read" },
    ),
  ]);

  if (!playlist) {
    return null;
  }

  const songs: Song[] = (
    (rows as unknown as { songs?: Song | null }[] | null) || []
  )
    .map((row) => row.songs)
    .filter((song): song is Song => Boolean(song));

  return {
    playlist: playlist as unknown as Playlist,
    songs,
  };
};

export default getPublicPlaylistById;
