import { supabase } from "@/lib/supabase";
import { SUPABASE_TABLES } from "@/constants";
import { runQuery } from "@/lib/utils/supabaseQuery";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";

export interface PlaylistOwnershipRecord {
  id: string;
  image_path: string | null;
}

/**
 * 指定されたプレイリストの所有者が userId であることを検証し、
 * 所有確認と同時に `id` / `image_path` を返却する。
 *
 * 注意: クライアント側の検証は改変ビルドからの直接呼び出しを防げないため、
 * Supabase 側の RLS (auth.uid() = user_id) と併用すること。
 */
export async function assertPlaylistOwnership(
  playlistId: string,
  userId: string,
): Promise<PlaylistOwnershipRecord> {
  if (!userId) {
    throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
  }

  const playlist = await runQuery<{
    id?: string;
    image_path?: string | null;
  } | null>(
    async () =>
      supabase
        .from(SUPABASE_TABLES.playlists)
        .select("id, image_path")
        .eq("id", playlistId)
        .eq("user_id", userId)
        .single(),
    { purpose: "read", errorPrefix: PLAYLIST_ERRORS.FORBIDDEN },
  );

  return {
    id: playlist?.id ?? playlistId,
    image_path: playlist?.image_path ?? null,
  };
}
