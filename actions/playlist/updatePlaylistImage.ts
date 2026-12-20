import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { playlists } from "@/lib/db/schema";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";

export interface UpdatePlaylistImageOptions {
  /**
   * 呼び出し元が既に所有権と `image_path` 未設定を確認済みの場合 true。
   * 事前 SELECT を省略し、条件付き UPDATE（`.is("image_path", null)`）1往復のみで更新する。
   */
  skipOwnershipCheck?: boolean;
}

/**
 * プレイリストの画像パスを更新する関数。
 * プレイリストの画像パスが空の場合のみ、指定された曲の画像パスで更新する。
 * これにより、プレイリストに最初に追加された曲の画像がプレイリストのサムネイルとして使用される。
 *
 * @param playlistId プレイリストID
 * @param songImagePath 曲の画像パス
 * @param userId 所有者ユーザーID
 * @param options 事前検証スキップ等のオプション
 */
const updatePlaylistImage = async (
  playlistId: string,
  songImagePath: string,
  userId: string,
  options?: UpdatePlaylistImageOptions,
): Promise<void> => {
  if (!userId) {
    throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
  }

  if (!options?.skipOwnershipCheck) {
    // 所有者のプレイリストのみ取得（他人のIDでは single() がエラーを返し更新に進まない）
    const playlistData = await runQuery(
      async () =>
        supabase
          .from(SUPABASE_TABLES.playlists)
          .select("image_path")
          .eq("id", playlistId)
          .eq("user_id", userId)
          .single(),
      { purpose: "read", errorPrefix: PLAYLIST_ERRORS.FORBIDDEN },
    );

    // 既に画像パスが設定されている場合は何もしない（最初に追加された曲の画像を維持）
    if (!playlistData || playlistData.image_path) {
      return;
    }
  }

  // 条件付き UPDATE でレースコンディションを防ぎ、更新された行がある場合のみ SQLite を更新する
  const updatedRows = await runQuery<{ id: string }[] | null>(async () =>
    supabase
      .from(SUPABASE_TABLES.playlists)
      .update({ image_path: songImagePath })
      .eq("id", playlistId)
      .eq("user_id", userId)
      .is("image_path", null)
      .select("id"),
  );

  if (Array.isArray(updatedRows) && updatedRows.length === 0) {
    return;
  }

  await db
    .update(playlists)
    .set({ imagePath: songImagePath })
    .where(
      and(
        eq(playlists.id, playlistId),
        eq(playlists.userId, userId),
        isNull(playlists.imagePath),
      ),
    );
};

export default updatePlaylistImage;
