import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { db } from "@/lib/db/client";
import { playlistSongs } from "@/lib/db/schema";
import getSongById from "@/actions/song/getSongById";
import updatePlaylistImage from "@/actions/playlist/updatePlaylistImage";
import { assertPlaylistOwnership } from "@/actions/playlist/assertPlaylistOwnership";
import { runQuery } from "@/lib/utils/supabaseQuery";

/**
 * プレイリストに曲を追加する関数
 *
 * @remarks
 * この関数は指定されたプレイリストに曲を追加し、必要に応じてプレイリストの画像を更新します。
 */

interface AddPlaylistSongProps {
  playlistId: string;
  userId: string;
  songId: string;
}

/**
 * プレイリストに曲を追加する
 *
 * @param props - 必要なパラメータを含むオブジェクト
 * @returns プレイリストIDと追加された曲のデータを含むオブジェクト
 * @throws データベースエラーが発生した場合
 *
 * @example
 * ```typescript
 * await addPlaylistSong({ playlistId: 'playlist-id-123', songId: 'song-id-456', userId: 'user-id-789' });
 * ```
 */
const addPlaylistSong = async ({
  playlistId,
  userId,
  songId,
}: AddPlaylistSongProps) => {
  await assertPlaylistOwnership(playlistId, userId);

  // データベースにプレイリスト曲情報を挿入（エラー時は共通ヘルパーが throw する）
  const inserted = await runQuery<{ id: string; created_at: string } | null>(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlistSongs)
        .insert({
          playlist_id: playlistId,
          user_id: userId,
          song_id: songId,
          song_type: "regular", // 通常の曲タイプとして登録
        })
        .select("id, created_at")
        .single(),
  );

  // ローカルファーストの表示に使う SQLite にもサーバー採番 ID で即時反映する
  await db.insert(playlistSongs).values({
    id: inserted?.id ?? `${playlistId}_${songId}_${Date.now()}`,
    playlistId,
    songId,
    addedAt: inserted?.created_at ?? new Date().toISOString(),
  });

  // 追加した曲の詳細情報とサムネイル更新はベストエフォート（失敗しても曲追加自体は維持）
  let songData = null;
  try {
    songData = await getSongById(songId);
    if (songData?.image_path) {
      await updatePlaylistImage(playlistId, songData.image_path, userId);
    }
  } catch (imageError) {
    console.warn("Failed to update playlist thumbnail:", imageError);
  }

  // プレイリストIDと曲データを返却
  return { playlistId, songData };
};

export default addPlaylistSong;
