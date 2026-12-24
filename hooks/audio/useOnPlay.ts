import { QueryClient, useQueryClient } from "@tanstack/react-query";
import incrementPlayCount from "@/actions/song/incrementPlayCount";
import usePlayHistory from "@/hooks/audio/usePlayHistory";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { useStableCallback } from "@/hooks/common/useStableCallback";
import { CACHED_QUERIES } from "@/constants";
import Song from "@/types";

const SONG_LIST_PATCH_KEYS = [
  [CACHED_QUERIES.songs],
  [CACHED_QUERIES.songsByGenre],
  [CACHED_QUERIES.playlistSongs],
  [CACHED_QUERIES.likedSongs],
  [CACHED_QUERIES.downloadedSongs],
  [CACHED_QUERIES.trendsSongs],
  [CACHED_QUERIES.getRecommendations],
] as const;

function incrementCountString(count?: string): string {
  return String((parseInt(String(count ?? 0), 10) || 0) + 1);
}

function patchSongPlayCount(
  song: Song | null | undefined,
  songId: string,
): Song | null | undefined {
  if (!song || song.id !== songId) {
    return song;
  }
  return {
    ...song,
    count: incrementCountString(song.count),
  };
}

function patchSongListPlayCount(oldData: unknown, songId: string): unknown {
  if (!Array.isArray(oldData)) {
    return oldData;
  }

  let changed = false;
  const next = oldData.map((item) => {
    if (
      item &&
      typeof item === "object" &&
      "id" in item &&
      (item as { id?: unknown }).id === songId
    ) {
      changed = true;
      return patchSongPlayCount(item as Song, songId);
    }
    return item;
  });

  return changed ? next : oldData;
}

async function applyPlayCountPatchToCache(
  queryClient: QueryClient,
  id: string,
): Promise<void> {
  // 単曲キャッシュを直接パッチ
  queryClient.setQueryData<Song | null>(
    [CACHED_QUERIES.song, "local", id],
    (old) => patchSongPlayCount(old, id),
  );

  // 該当曲を含む配列キャッシュのみを直接パッチ（非配列・未含有配列は参照不変）
  for (const queryKey of SONG_LIST_PATCH_KEYS) {
    queryClient.setQueriesData({ queryKey }, (old) =>
      patchSongListPlayCount(old, id),
    );
  }

  // ランキングは即再フェッチせず stale 化に留める
  await queryClient.invalidateQueries({
    queryKey: [CACHED_QUERIES.topPlayedSongs],
    refetchType: "none",
  });
}

/**
 * 曲の再生回数を更新するカスタムフック
 * 再生ごとの広範囲 invalidateQueries 嵐を防ぎ、該当曲キャッシュのみをパッチする。
 * @returns {function} 曲のIDを受け取り、再生回数を更新する関数
 */
const useOnPlay = () => {
  const { isOnline } = useNetworkStatus();
  const playHistory = usePlayHistory();
  const queryClient = useQueryClient();

  // 再生回数を更新する関数
  const onPlay = useStableCallback(async (id: string) => {
    // オフライン時は実行しない
    if (!isOnline) {
      return false;
    }

    if (!id) {
      console.error("再生回数更新エラー: IDが指定されていません");
      return false;
    }

    try {
      // Supabase / SQLite の再生回数を action 経由で更新
      await incrementPlayCount(id);

      // 再生履歴の記録失敗で再生回数キャッシュパッチまでスキップされないよう分離する
      try {
        await playHistory.recordPlay(id);
      } catch (historyError) {
        console.error("再生履歴の記録中にエラーが発生しました:", historyError);
      }

      await applyPlayCountPatchToCache(queryClient, id);

      return true;
    } catch (error) {
      console.error("再生回数更新中に予期せぬエラーが発生しました:", error);
      return false;
    }
  });

  return onPlay;
};

export default useOnPlay;
