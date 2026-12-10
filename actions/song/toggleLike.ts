import { and, eq, sql } from "drizzle-orm";
import { supabase } from "@/lib/supabase";
import { db } from "@/lib/db/client";
import { likedSongs, songs } from "@/lib/db/schema";
import { SUPABASE_TABLES } from "@/constants";
import { withSupabaseRetry } from "@/lib/utils/retry";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { LIKE_ERRORS } from "@/constants/errorMessages";

/**
 * Supabase の like_count をベストエフォートで更新する（RPC版）
 */
async function updateRemoteLikeCount(songId: string, increment: number) {
  try {
    await withSupabaseRetry(async () => {
      return await supabase.rpc("increment_like_count", {
        song_id: songId,
        increment_value: increment,
      });
    });
  } catch (error) {
    console.warn("[Like] like_count RPC update failed:", error);
  }
}

/**
 * 曲のいいねの追加/解除を Supabase と SQLite の両方に反映する
 *
 * @param {string} songId 曲のID
 * @param {string} userId ユーザーID
 * @param {boolean} isCurrentlyLiked 現在いいねしているか（trueなら解除、falseなら追加）
 * @returns {Promise<boolean>} 操作後のいいね状態
 * @throws {Error} Supabaseの操作に失敗した場合
 */
const toggleLike = async (
  songId: string,
  userId: string,
  isCurrentlyLiked: boolean
): Promise<boolean> => {
  if (isCurrentlyLiked) {
    // いいねを解除
    // 1. Supabase から削除（先に実行、リトライ付き）
    await runQuery(
      async () =>
        supabase
          .from(SUPABASE_TABLES.likedSongsRegular)
          .delete()
          .eq("user_id", userId)
          .eq("song_id", songId),
      { errorPrefix: LIKE_ERRORS.SUPABASE_DELETE_FAILED },
    );

    // 2. Supabase の like_count をベストエフォート更新
    await updateRemoteLikeCount(songId, -1);

    // 3. ローカルDB更新をトランザクションでアトミックに反映
    await db.transaction(async (tx) => {
      await tx
        .delete(likedSongs)
        .where(
          and(eq(likedSongs.userId, userId), eq(likedSongs.songId, songId))
        );
      await tx
        .update(songs)
        .set({
          likeCount: sql`MAX(0, COALESCE(${songs.likeCount}, 0) + -1)`,
        })
        .where(eq(songs.id, songId));
    });
  } else {
    // いいねを追加
    // 1. Supabase に追加（先に実行、リトライ付き）
    await runQuery(
      async () =>
        supabase.from(SUPABASE_TABLES.likedSongsRegular).insert({
          user_id: userId,
          song_id: songId,
        }),
      { errorPrefix: LIKE_ERRORS.SUPABASE_INSERT_FAILED },
    );

    // 2. Supabase の like_count をベストエフォート更新
    await updateRemoteLikeCount(songId, 1);

    // 3. ローカルDB更新をトランザクションでアトミックに反映
    await db.transaction(async (tx) => {
      await tx
        .insert(likedSongs)
        .values({
          userId,
          songId,
          likedAt: new Date().toISOString(),
        })
        .onConflictDoNothing();
      await tx
        .update(songs)
        .set({
          likeCount: sql`MAX(0, COALESCE(${songs.likeCount}, 0) + 1)`,
        })
        .where(eq(songs.id, songId));
    });
  }

  return !isCurrentlyLiked;
};

export default toggleLike;
