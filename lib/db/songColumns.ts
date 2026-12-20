import { songs } from "@/lib/db/schema";

/**
 * ローカル SQLite の一覧取得用軽量カラム投影。
 * 長文の lyrics カラムを除外して同期読取・メモリ消費を削減する。
 * （歌詞が必要な Player.tsx / SongDetailScreen は useGetLocalSongById で単曲取得する）
 *
 * 既存テストが `@/lib/db/schema` をモックして `songs` のみを定義するケースと
 * 互換性を保つため、`lib/db/schema.ts` とは独立したモジュールに配置している。
 */
export const SONG_LIST_COLUMNS = {
  id: songs.id,
  userId: songs.userId,
  title: songs.title,
  author: songs.author,
  songPath: songs.songPath,
  imagePath: songs.imagePath,
  videoPath: songs.videoPath,
  originalSongPath: songs.originalSongPath,
  originalImagePath: songs.originalImagePath,
  originalVideoPath: songs.originalVideoPath,
  duration: songs.duration,
  genre: songs.genre,
  createdAt: songs.createdAt,
  downloadedAt: songs.downloadedAt,
  lastPlayedAt: songs.lastPlayedAt,
  playCount: songs.playCount,
  likeCount: songs.likeCount,
} as const;

/**
 * Supabase の songs 一覧取得用カラム指定。
 * lyrics（長文）と duration（Supabase songs テーブルに未存在）を含めない。
 */
export const SUPABASE_SONG_LIST_COLUMNS =
  "id, user_id, title, author, song_path, image_path, video_path, genre, count, like_count, created_at";

/**
 * Supabase の playlists 一覧／公開詳細取得用カラム指定。
 * PlaylistBoard での作成者名表示を維持するため user_name を含める。
 */
export const SUPABASE_PLAYLIST_COLUMNS =
  "id, user_id, title, image_path, is_public, created_at, user_name";

/**
 * Supabase 検索・ジャンル一覧クエリのデフォルト取得上限。
 */
export const SUPABASE_LIST_LIMIT = 50;
