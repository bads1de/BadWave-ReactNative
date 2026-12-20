import { Platform } from "react-native";
import type { BufferOptions, VideoSourceObject } from "expo-video";

/** expo-video のディスクキャッシュ上限（100MB） */
export const VIDEO_CACHE_MAX_SIZE_BYTES = 100 * 1024 * 1024;

/** プレビュー動画・背景動画向けの省メモリバッファ設定 */
export const PREVIEW_BUFFER_OPTIONS: BufferOptions = {
  preferredForwardBufferDuration: 6,
  minBufferForPlayback: 1.5,
};

const REMOTE_HTTP_SCHEME_REGEX = /^https?:\/\//i;
const HLS_MANIFEST_REGEX = /\.m3u8(?:$|[?#])/i;

/**
 * 指定 URL が expo-video の useCaching 対象かどうかを判定する。
 * - http/https のみ対象（file:// や content:// 等は除外）
 * - iOS は OS 制約により HLS (.m3u8) のキャッシュ非対応のため除外
 */
export function isCacheableRemoteMediaUrl(
  uri: string,
  platformOS: string = Platform.OS,
): boolean {
  const trimmed = uri.trim();
  if (!trimmed || !REMOTE_HTTP_SCHEME_REGEX.test(trimmed)) {
    return false;
  }
  if (platformOS === "ios" && HLS_MANIFEST_REGEX.test(trimmed)) {
    return false;
  }
  return true;
}

/**
 * URI 文字列からキャッシュ設定済みの VideoSourceObject を生成する。
 */
export function createCachedVideoSource(
  uri: string | null | undefined,
  platformOS: string = Platform.OS,
): VideoSourceObject | null {
  if (!uri) return null;
  const trimmed = uri.trim();
  if (!trimmed) return null;

  return {
    uri: trimmed,
    useCaching: isCacheableRemoteMediaUrl(trimmed, platformOS),
  };
}
