import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/constants/queryKeys";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";
import createPlaylist from "@/actions/playlist/createPlaylist";
import { Playlist } from "@/types";

/**
 * プレイリスト作成のミューテーションフック
 * オンライン時のみ操作可能。Supabase と SQLite の両方に書き込む。
 *
 * @param userId ユーザーID
 */
export function useCreatePlaylist(userId?: string) {
  const queryClient = useQueryClient();
  const { isOnline } = useNetworkStatus();
  const playlistsKey = queryKeys.playlists(userId);

  return useMutation({
    mutationFn: async ({
      title,
      isPublic = false,
    }: {
      title: string;
      isPublic?: boolean;
    }) => {
      if (!userId) {
        throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
      }

      if (!isOnline) {
        throw new Error(PLAYLIST_ERRORS.OFFLINE);
      }

      // createPlaylist 内部の runQuery がリトライを行うため、ここで二重に包まない
      return createPlaylist({ userId, title, isPublic });
    },
    onMutate: async ({ title, isPublic = false }) => {
      await queryClient.cancelQueries({
        queryKey: playlistsKey,
      });

      const previousPlaylists = queryClient.getQueryData<Playlist[]>(
        playlistsKey,
      );

      queryClient.setQueryData<Playlist[]>(playlistsKey, (old) => [
        ...(old || []),
        {
          id: `temp_${Date.now()}`,
          title,
          is_public: isPublic,
          user_id: userId ?? "",
          created_at: new Date().toISOString(),
        },
      ]);

      return { previousPlaylists };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: playlistsKey,
      });
    },
    onError: (_error, _variables, context) => {
      if (!context) return;
      if (context.previousPlaylists !== undefined) {
        queryClient.setQueryData(playlistsKey, context.previousPlaylists);
      } else {
        queryClient.removeQueries({ queryKey: playlistsKey, exact: true });
      }
    },
  });
}

export default useCreatePlaylist;
