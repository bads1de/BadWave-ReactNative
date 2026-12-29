import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CACHED_QUERIES } from "@/constants";
import { queryKeys } from "@/constants/queryKeys";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";
import deletePlaylist from "@/actions/playlist/deletePlaylist";
import renamePlaylist from "@/actions/playlist/renamePlaylist";
import togglePublicPlaylist from "@/actions/playlist/togglePublicPlaylist";
import { AUTH_ERRORS, PLAYLIST_ERRORS } from "@/constants/errorMessages";
import { Playlist } from "@/types";

interface TogglePublicVariables {
  playlistId: string;
  isPublic: boolean;
}

interface RenamePlaylistVariables {
  playlistId: string;
  title: string;
}

interface DeletePlaylistVariables {
  playlistId: string;
}

/**
 * 対象プレイリストが公開状態かどうかをローカルキャッシュから判定する。
 * キャッシュに存在せず判定できない場合は安全側（無効化する）に倒す。
 */
function shouldInvalidatePublicPlaylists(
  playlistId: string,
  previousPlaylist: Playlist | null | undefined,
  previousPlaylists: Playlist[] | undefined,
): boolean {
  const target =
    previousPlaylist ?? previousPlaylists?.find((p) => p.id === playlistId);

  if (!target || typeof target.is_public !== "boolean") {
    return true;
  }

  return target.is_public;
}

export function useMutatePlaylist(userId?: string) {
  const queryClient = useQueryClient();
  const { isOnline } = useNetworkStatus();
  const playlistsKey = queryKeys.playlists(userId);

  const togglePublic = useMutation({
    mutationFn: async ({ playlistId, isPublic }: TogglePublicVariables) => {
      if (!userId) {
        throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
      }

      if (!isOnline) {
        throw new Error(PLAYLIST_ERRORS.EDIT_OFFLINE);
      }

      await togglePublicPlaylist(playlistId, userId, isPublic);
      return { playlistId };
    },
    onMutate: async ({ playlistId, isPublic }) => {
      await queryClient.cancelQueries({
        queryKey: playlistsKey,
      });
      await queryClient.cancelQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });

      const previousPlaylists = queryClient.getQueryData<Playlist[]>(
        playlistsKey,
      );
      const previousPlaylist = queryClient.getQueryData<Playlist>(
        queryKeys.playlistById(playlistId),
      );

      // 変数 isPublic は呼び出し元で反転済みの「新しい値」を渡す契約のため、
      // そのまま is_public に書き込む（再反転すると元に戻ってしまう）
      queryClient.setQueryData<Playlist[]>(playlistsKey, (old) =>
        (old || []).map((p) =>
          p.id === playlistId ? { ...p, is_public: isPublic } : p,
        ),
      );
      queryClient.setQueryData<Playlist>(
        queryKeys.playlistById(playlistId),
        (old) => (old ? { ...old, is_public: isPublic } : old),
      );

      return { previousPlaylists, previousPlaylist };
    },
    onSuccess: ({ playlistId }) => {
      queryClient.invalidateQueries({ queryKey: playlistsKey });
      queryClient.invalidateQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });
      queryClient.invalidateQueries({
        queryKey: [CACHED_QUERIES.getPublicPlaylists, "list"],
      });
      queryClient.invalidateQueries({
        queryKey: [CACHED_QUERIES.getPublicPlaylists, "detail", playlistId],
      });
    },
    onError: (_error, { playlistId }, context) => {
      if (!context) return;
      if (context.previousPlaylists !== undefined) {
        queryClient.setQueryData(playlistsKey, context.previousPlaylists);
      } else {
        queryClient.removeQueries({ queryKey: playlistsKey, exact: true });
      }
      if (context.previousPlaylist !== undefined) {
        queryClient.setQueryData(
          queryKeys.playlistById(playlistId),
          context.previousPlaylist,
        );
      } else {
        queryClient.removeQueries({
          queryKey: queryKeys.playlistById(playlistId),
          exact: true,
        });
      }
    },
  });

  const rename = useMutation({
    mutationFn: async ({ playlistId, title }: RenamePlaylistVariables) => {
      if (!userId) {
        throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
      }

      if (!isOnline) {
        throw new Error(PLAYLIST_ERRORS.EDIT_OFFLINE);
      }

      await renamePlaylist(playlistId, title, userId);
      return { playlistId };
    },
    onMutate: async ({ playlistId, title }) => {
      await queryClient.cancelQueries({
        queryKey: playlistsKey,
      });
      await queryClient.cancelQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });

      const previousPlaylists = queryClient.getQueryData<Playlist[]>(
        playlistsKey,
      );
      const previousPlaylist = queryClient.getQueryData<Playlist>(
        queryKeys.playlistById(playlistId),
      );
      const shouldInvalidatePublic = shouldInvalidatePublicPlaylists(
        playlistId,
        previousPlaylist,
        previousPlaylists,
      );

      queryClient.setQueryData<Playlist[]>(playlistsKey, (old) =>
        (old || []).map((p) => (p.id === playlistId ? { ...p, title } : p)),
      );
      queryClient.setQueryData<Playlist>(
        queryKeys.playlistById(playlistId),
        (old) => (old ? { ...old, title } : old),
      );

      return { previousPlaylists, previousPlaylist, shouldInvalidatePublic };
    },
    onSuccess: ({ playlistId }, _variables, context) => {
      queryClient.invalidateQueries({ queryKey: playlistsKey });
      queryClient.invalidateQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });
      if (context?.shouldInvalidatePublic ?? true) {
        queryClient.invalidateQueries({
          queryKey: [CACHED_QUERIES.getPublicPlaylists, "list"],
        });
        queryClient.invalidateQueries({
          queryKey: [CACHED_QUERIES.getPublicPlaylists, "detail", playlistId],
        });
      }
    },
    onError: (_error, { playlistId }, context) => {
      if (!context) return;
      if (context.previousPlaylists !== undefined) {
        queryClient.setQueryData(playlistsKey, context.previousPlaylists);
      } else {
        queryClient.removeQueries({ queryKey: playlistsKey, exact: true });
      }
      if (context.previousPlaylist !== undefined) {
        queryClient.setQueryData(
          queryKeys.playlistById(playlistId),
          context.previousPlaylist,
        );
      } else {
        queryClient.removeQueries({
          queryKey: queryKeys.playlistById(playlistId),
          exact: true,
        });
      }
    },
  });

  const remove = useMutation({
    mutationFn: async ({ playlistId }: DeletePlaylistVariables) => {
      if (!userId) {
        throw new Error(AUTH_ERRORS.USER_ID_REQUIRED);
      }

      if (!isOnline) {
        throw new Error(PLAYLIST_ERRORS.EDIT_OFFLINE);
      }

      await deletePlaylist(playlistId, userId);
      return { playlistId };
    },
    onMutate: async ({ playlistId }) => {
      await queryClient.cancelQueries({
        queryKey: playlistsKey,
      });
      await queryClient.cancelQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });

      const previousPlaylists = queryClient.getQueryData<Playlist[]>(
        playlistsKey,
      );
      const previousPlaylist = queryClient.getQueryData<Playlist | null>(
        queryKeys.playlistById(playlistId),
      );
      const shouldInvalidatePublic = shouldInvalidatePublicPlaylists(
        playlistId,
        previousPlaylist,
        previousPlaylists,
      );

      queryClient.setQueryData<Playlist[]>(playlistsKey, (old) =>
        (old || []).filter((p) => p.id !== playlistId),
      );
      queryClient.setQueryData<Playlist | null>(
        queryKeys.playlistById(playlistId),
        null,
      );

      return { previousPlaylists, previousPlaylist, shouldInvalidatePublic };
    },
    onSuccess: ({ playlistId }, _variables, context) => {
      queryClient.invalidateQueries({ queryKey: playlistsKey });
      queryClient.invalidateQueries({
        queryKey: queryKeys.playlistById(playlistId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.playlistSongs(playlistId),
      });
      queryClient.invalidateQueries({
        queryKey: [CACHED_QUERIES.playlistStatus],
      });
      if (context?.shouldInvalidatePublic ?? true) {
        queryClient.invalidateQueries({
          queryKey: [CACHED_QUERIES.getPublicPlaylists, "list"],
        });
        queryClient.removeQueries({
          queryKey: [CACHED_QUERIES.getPublicPlaylists, "detail", playlistId],
        });
      }
    },
    onError: (_error, { playlistId }, context) => {
      if (!context) return;
      if (context.previousPlaylists !== undefined) {
        queryClient.setQueryData(playlistsKey, context.previousPlaylists);
      } else {
        queryClient.removeQueries({ queryKey: playlistsKey, exact: true });
      }
      if (context.previousPlaylist !== undefined) {
        queryClient.setQueryData(
          queryKeys.playlistById(playlistId),
          context.previousPlaylist,
        );
      } else {
        queryClient.removeQueries({
          queryKey: queryKeys.playlistById(playlistId),
          exact: true,
        });
      }
    },
  });

  return {
    togglePublic,
    rename,
    remove,
  };
}

export default useMutatePlaylist;
