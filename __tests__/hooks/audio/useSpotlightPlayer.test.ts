import { renderHook } from "@testing-library/react-native";
import { useSpotlightPlayer } from "@/hooks/audio/useSpotlightPlayer";
import { useVideoPlayer } from "expo-video";
import { PREVIEW_BUFFER_OPTIONS } from "@/lib/audio/videoPlayerConfig";

jest.mock("expo-video", () => ({
  useVideoPlayer: jest.fn(),
}));

describe("useSpotlightPlayer", () => {
  const mockPlayer = {
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
    bufferOptions: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useVideoPlayer as jest.Mock).mockReturnValue(mockPlayer);
  });

  it("リモート文字列 URL を useCaching: true のソースへ変換し、loop と bufferOptions を設定する", () => {
    const source = "http://example.com/video.mp4";
    renderHook(() => useSpotlightPlayer(source, true));

    expect(useVideoPlayer).toHaveBeenCalledWith(
      { uri: source, useCaching: true },
      expect.any(Function),
    );

    const setupFn = (useVideoPlayer as jest.Mock).mock.calls[0][1];
    const testPlayer = { loop: false, bufferOptions: {}, pause: jest.fn() };
    setupFn(testPlayer);
    expect(testPlayer.loop).toBe(true);
    expect(testPlayer.bufferOptions).toEqual(PREVIEW_BUFFER_OPTIONS);
  });

  it("ローカル file:// URL は useCaching: false で渡す", () => {
    const source = "file:///data/user/0/spot.mp4";
    renderHook(() => useSpotlightPlayer(source, true));

    expect(useVideoPlayer).toHaveBeenCalledWith(
      { uri: source, useCaching: false },
      expect.any(Function),
    );
  });

  it("plays when visible", () => {
    renderHook(() => useSpotlightPlayer("https://example.com/v.mp4", true));
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  it("pauses when not visible", () => {
    renderHook(() => useSpotlightPlayer("https://example.com/v.mp4", false));
    expect(mockPlayer.pause).toHaveBeenCalled();
  });
});
