import { CACHED_QUERIES } from "@/constants";

/**
 * アプリ全体の TanStack Query キーを統一管理するファクトリ
 */
export const queryKeys = {
  playlists: (userId?: string) =>
    [CACHED_QUERIES.playlists, "user", userId] as const,
  playlistById: (playlistId?: string) =>
    [CACHED_QUERIES.playlistById, playlistId] as const,
  playlistSongs: (playlistId?: string) =>
    [CACHED_QUERIES.playlistSongs, playlistId] as const,
  playlistStatus: (songId?: string, userId?: string) =>
    [CACHED_QUERIES.playlistStatus, songId, userId] as const,
  likedSongs: (userId?: string) =>
    [CACHED_QUERIES.likedSongs, userId] as const,
  likeStatus: (userId?: string, songId?: string) =>
    [CACHED_QUERIES.likedSongs, userId, "status", songId] as const,
  storageSize: () => [CACHED_QUERIES.storageSize] as const,
  downloadedSongs: () => [CACHED_QUERIES.downloadedSongs] as const,
  downloadStatus: (songId?: string) =>
    [CACHED_QUERIES.downloadStatus, songId] as const,
} as const;
