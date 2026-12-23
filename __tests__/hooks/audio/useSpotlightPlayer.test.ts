import { renderHook } from "@testing-library/react-native";
import { useSpotlightPlayer } from "@/hooks/audio/useSpotlightPlayer";
import { useVideoPlayer } from "expo-video";
import { PREVIEW_BUFFER_OPTIONS } from "@/lib/audio/videoPlayerConfig";
import { useAppState } from "@/hooks/common/useAppState";

jest.mock("expo-video", () => ({
  useVideoPlayer: jest.fn(),
}));

jest.mock("@/hooks/common/useAppState", () => ({
  useAppState: jest.fn(() => "active"),
}));

describe("useSpotlightPlayer", () => {
  const mockPlayer = {
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
    keepScreenOnWhilePlaying: true,
    bufferOptions: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useAppState as jest.Mock).mockReturnValue("active");
    (useVideoPlayer as jest.Mock).mockReturnValue(mockPlayer);
  });

  it("リモート文字列 URL を useCaching: true のソースへ変換し、loop・keepScreenOnWhilePlaying・bufferOptions を設定する", () => {
    const source = "http://example.com/video.mp4";
    renderHook(() => useSpotlightPlayer(source, true));

    expect(useVideoPlayer).toHaveBeenCalledWith(
      { uri: source, useCaching: true },
      expect.any(Function),
    );

    const setupFn = (useVideoPlayer as jest.Mock).mock.calls[0][1];
    const testPlayer = {
      loop: false,
      keepScreenOnWhilePlaying: true,
      bufferOptions: {},
      pause: jest.fn(),
    };
    setupFn(testPlayer);
    expect(testPlayer.loop).toBe(true);
    expect(testPlayer.keepScreenOnWhilePlaying).toBe(false);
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

  it("plays when visible and app is active", () => {
    renderHook(() => useSpotlightPlayer("https://example.com/v.mp4", true));
    expect(mockPlayer.play).toHaveBeenCalled();
  });

  it("pauses when not visible", () => {
    renderHook(() => useSpotlightPlayer("https://example.com/v.mp4", false));
    expect(mockPlayer.pause).toHaveBeenCalled();
  });

  it("pauses when visible but app is in background", () => {
    (useAppState as jest.Mock).mockReturnValue("background");
    renderHook(() => useSpotlightPlayer("https://example.com/v.mp4", true));
    expect(mockPlayer.pause).toHaveBeenCalled();
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });
});
