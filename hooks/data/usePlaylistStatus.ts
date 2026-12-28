import { useCallback } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { Playlist } from "@/types";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/constants/queryKeys";
import { CACHE_CONFIG } from "@/constants";
import getSongPlaylistStatus from "@/actions/playlist/getSongPlaylistStatus";

interface UsePlaylistStatusProps {
  songId: string;
  playlists: Playlist[];
}

/**
 * usePlaylistStatus フックは、特定の曲が各プレイリストに含まれているかどうかを管理します。
 * TanStack Query を使用してフェッチとキャッシュを管理します。
 *
 * @param {Object} props - プロパティ。
 * @param {string} props.songId - 曲の ID。
 * @param {Playlist[]} props.playlists - プレイリストのリスト。
 *
 * @returns {Object} useQuery の結果オブジェクト。data には Record<string, boolean> が含まれます。
 */
const usePlaylistStatus = ({ songId, playlists }: UsePlaylistStatusProps) => {
  const { session } = useAuth();

  const selectFn = useCallback(
    (data: string[]) => {
      const includedSet = new Set(data);
      const statusMap: Record<string, boolean> = {};
      playlists.forEach((playlist) => {
        statusMap[playlist.id] = includedSet.has(playlist.id);
      });
      return statusMap;
    },
    [playlists]
  );

  return useQuery({
    queryKey: queryKeys.playlistStatus(songId, session?.user.id),
    queryFn: () => getSongPlaylistStatus(songId, session!.user.id),
    select: selectFn,
    staleTime: CACHE_CONFIG.staleTime,
    gcTime: CACHE_CONFIG.gcTime,
    refetchOnMount: "always",
    enabled: !!songId && !!session?.user.id,
    networkMode: "always",
  });
};

export default usePlaylistStatus;

