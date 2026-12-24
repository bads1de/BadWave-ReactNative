import { eq } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { db } from "@/lib/db/client";
import { playlistSongs, songs } from "@/lib/db/schema";
import updatePlaylistImage from "@/actions/playlist/updatePlaylistImage";
import { assertPlaylistOwnership } from "@/actions/playlist/assertPlaylistOwnership";
import { runQuery } from "@/lib/utils/supabaseQuery";

/**
 * プレイリストに曲を追加する関数
 *
 * @remarks
 * 所有権確認と同時に `image_path` を取得し、既にサムネイル設定済みの場合は
 * 2往復（所有権確認 + INSERT）のみで完了させる。
 * 未設定の場合はローカル SQLite の `originalImagePath` を優先参照し、
 * 条件付き UPDATE（`.is("image_path", null)`）で設定する。
 */

interface AddPlaylistSongProps {
  playlistId: string;
  userId: string;
  songId: string;
}

const resolveRemoteSongImagePath = async (
  songId: string,
): Promise<string | null> => {
  // 1. ローカル SQLite の originalImagePath を優先（ローカル file:// パスをリモートへ書き込まない）
  const localRows = await db
    .select({ originalImagePath: songs.originalImagePath })
    .from(songs)
    .where(eq(songs.id, songId))
    .limit(1);

  const localOriginalImagePath = localRows[0]?.originalImagePath;
  if (localOriginalImagePath) {
    return localOriginalImagePath;
  }

  // 2. ローカル未同期時のみ Supabase songs から image_path の1カラムを取得
  const remoteSong = await runQuery<{ image_path?: string | null } | null>(
    async () =>
      supabase
        .from(SUPABASE_TABLES.songs)
        .select("image_path")
        .eq("id", songId)
        .maybeSingle(),
    { purpose: "read" },
  );

  return remoteSong?.image_path ?? null;
};

/**
 * プレイリストに曲を追加する
 */
const addPlaylistSong = async ({
  playlistId,
  userId,
  songId,
}: AddPlaylistSongProps) => {
  const ownership = await assertPlaylistOwnership(playlistId, userId);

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

  // ローカルファーストの表示に使う SQLite にもサーバー採番 ID で即時反映する（同期との競合衝突は無視）
  await db
    .insert(playlistSongs)
    .values({
      id: inserted?.id ?? `${playlistId}_${songId}_${Date.now()}`,
      playlistId,
      songId,
      addedAt: inserted?.created_at ?? new Date().toISOString(),
    })
    .onConflictDoNothing();

  // プレイリストのサムネイルが未設定のときのみベストエフォートで設定する
  let imagePath: string | null = null;
  if (!ownership.image_path) {
    try {
      imagePath = await resolveRemoteSongImagePath(songId);
      if (imagePath) {
        await updatePlaylistImage(playlistId, imagePath, userId, {
          skipOwnershipCheck: true,
        });
      }
    } catch (imageError) {
      console.warn("Failed to update playlist thumbnail:", imageError);
    }
  }

  return { playlistId, imagePath };
};

export default addPlaylistSong;
