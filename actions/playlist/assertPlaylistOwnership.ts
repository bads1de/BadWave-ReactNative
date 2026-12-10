import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";

/**
 * 指定されたプレイリストの所有者が userId であることを検証する。
 *
 * 注意: クライアント側の検証は改変ビルドからの直接呼び出しを防げないため、
 * Supabase 側の RLS (auth.uid() = user_id) と併用すること。
 */
export async function assertPlaylistOwnership(
  playlistId: string,
  userId: string,
): Promise<void> {
  if (!userId) {
    throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
  }

  await runQuery(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlists)
        .select("id")
        .eq("id", playlistId)
        .eq("user_id", userId)
        .single(),
    { purpose: "read", errorPrefix: PLAYLIST_ERRORS.FORBIDDEN },
  );
}
