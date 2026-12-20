import {
  VIDEO_CACHE_MAX_SIZE_BYTES,
  PREVIEW_BUFFER_OPTIONS,
  isCacheableRemoteMediaUrl,
  createCachedVideoSource,
} from "@/lib/audio/videoPlayerConfig";

describe("videoPlayerConfig", () => {
  it("キャッシュ上限とプレビューバッファ定数が期待値である", () => {
    expect(VIDEO_CACHE_MAX_SIZE_BYTES).toBe(100 * 1024 * 1024);
    expect(PREVIEW_BUFFER_OPTIONS).toEqual({
      preferredForwardBufferDuration: 6,
      minBufferForPlayback: 1.5,
    });
  });

  describe("isCacheableRemoteMediaUrl", () => {
    it("http/https の MP4 URL はキャッシュ可能と判定する", () => {
      expect(
        isCacheableRemoteMediaUrl("https://example.com/video.mp4", "android"),
      ).toBe(true);
      expect(
        isCacheableRemoteMediaUrl("http://example.com/video.mp4", "ios"),
      ).toBe(true);
    });

    it("ローカル file:// や空文字や非 http(s) は false を返す", () => {
      expect(
        isCacheableRemoteMediaUrl("file:///data/user/0/song.mp4", "android"),
      ).toBe(false);
      expect(isCacheableRemoteMediaUrl("", "android")).toBe(false);
      expect(isCacheableRemoteMediaUrl("   ", "ios")).toBe(false);
      expect(isCacheableRemoteMediaUrl("content://media/123", "android")).toBe(
        false,
      );
    });

    it("iOS では .m3u8（クエリ付き含む）を false、Android では true と判定する", () => {
      expect(
        isCacheableRemoteMediaUrl(
          "https://example.com/stream/index.m3u8",
          "ios",
        ),
      ).toBe(false);
      expect(
        isCacheableRemoteMediaUrl(
          "https://example.com/stream/index.M3U8?token=abc",
          "ios",
        ),
      ).toBe(false);
      expect(
        isCacheableRemoteMediaUrl(
          "https://example.com/stream/index.m3u8?token=abc",
          "android",
        ),
      ).toBe(true);
    });
  });

  describe("createCachedVideoSource", () => {
    it("null / undefined / 空文字は null を返す", () => {
      expect(createCachedVideoSource(null)).toBeNull();
      expect(createCachedVideoSource(undefined)).toBeNull();
      expect(createCachedVideoSource("")).toBeNull();
      expect(createCachedVideoSource("   ")).toBeNull();
    });

    it("リモート MP4 には useCaching: true を付与する", () => {
      expect(
        createCachedVideoSource("https://example.com/video.mp4", "android"),
      ).toEqual({
        uri: "https://example.com/video.mp4",
        useCaching: true,
      });
    });

    it("ローカル file:// には useCaching: false を付与する", () => {
      expect(
        createCachedVideoSource("file:///path/to/local.mp4", "android"),
      ).toEqual({
        uri: "file:///path/to/local.mp4",
        useCaching: false,
      });
    });

    it("iOS の HLS URL には useCaching: false を付与する", () => {
      expect(
        createCachedVideoSource("https://example.com/live.m3u8", "ios"),
      ).toEqual({
        uri: "https://example.com/live.m3u8",
        useCaching: false,
      });
    });
  });
});
