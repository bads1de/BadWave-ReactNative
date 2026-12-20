import { renderHook, act } from "@testing-library/react-native";
import { AppState, AppStateStatus } from "react-native";
import {
  useOnRepeatPlayer,
  useOnRepeatAudioPlayer,
} from "@/hooks/audio/useOnRepeatPlayer";
import Song from "@/types";
import { useVideoPlayer } from "expo-video";
import { useOnRepeatStore } from "@/hooks/stores/useOnRepeatStore";
import { PREVIEW_BUFFER_OPTIONS } from "@/lib/audio/videoPlayerConfig";

jest.mock("expo-video", () => ({
  useVideoPlayer: jest.fn(),
}));

jest.mock("@/hooks/stores/useOnRepeatStore", () => ({
  useOnRepeatStore: jest.fn(),
}));

type MockPlayer = {
  play: jest.Mock;
  pause: jest.Mock;
  loop: boolean;
  muted: boolean;
  keepScreenOnWhilePlaying: boolean;
  bufferOptions: Record<string, unknown>;
  duration: number;
  currentTime: number;
  addListener: jest.Mock;
  _emit: (event: string, payload?: any) => void;
};

function createMockPlayer(duration = 180): MockPlayer {
  const listeners: Record<string, Array<(payload?: any) => void>> = {};
  return {
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
    muted: false,
    keepScreenOnWhilePlaying: true,
    bufferOptions: {},
    duration,
    currentTime: 0,
    addListener: jest.fn((event: string, cb: (payload?: any) => void) => {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
      return {
        remove: jest.fn(() => {
          const list = listeners[event];
          if (!list) return;
          const idx = list.indexOf(cb);
          if (idx !== -1) list.splice(idx, 1);
        }),
      };
    }),
    _emit: (event: string, payload?: any) => {
      (listeners[event] ?? []).forEach((cb) => cb(payload));
    },
  };
}

describe("useOnRepeatPlayer / useOnRepeatAudioPlayer", () => {
  let mockVideoPlayer: MockPlayer;
  let appStateListeners: Array<(state: AppStateStatus) => void>;
  let addEventListenerSpy: jest.SpyInstance;
  const initialAppState = AppState.currentState;

  const songWithVideo: Song = {
    id: "1",
    title: "Video Song",
    author: "Artist",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    video_path: "https://example.com/video.mp4",
    user_id: "user1",
    created_at: "2024-01-01",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    appStateListeners = [];
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
      configurable: true,
    });
    addEventListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, callback) => {
        appStateListeners.push(callback);
        return {
          remove: jest.fn(() => {
            const idx = appStateListeners.indexOf(callback);
            if (idx !== -1) appStateListeners.splice(idx, 1);
          }),
        } as any;
      });

    mockVideoPlayer = createMockPlayer(180);
    (useVideoPlayer as jest.Mock).mockReturnValue(mockVideoPlayer);
    (useOnRepeatStore as unknown as jest.Mock).mockImplementation(
      (selector: any) =>
        selector({ startPercentages: { "1": 0.5, "2": 0.5, "3": 0.5 } }),
    );
  });

  afterEach(() => {
    addEventListenerSpy.mockRestore();
    Object.defineProperty(AppState, "currentState", {
      value: initialAppState,
      writable: true,
      configurable: true,
    });
  });

  describe("ソース設定と初期化オプション", () => {
    it("createCachedVideoSource 形式のソースを渡し、setup で loop/keepScreenOnWhilePlaying/bufferOptions/muted を設定する", () => {
      renderHook(() => useOnRepeatPlayer(songWithVideo, true));

      expect(useVideoPlayer).toHaveBeenCalledWith(
        { uri: songWithVideo.video_path, useCaching: true },
        expect.any(Function),
      );
      expect(useVideoPlayer).toHaveBeenCalledWith(
        { uri: songWithVideo.song_path, useCaching: true },
        expect.any(Function),
      );

      const videoSetup = (useVideoPlayer as jest.Mock).mock.calls[0][1];
      const testVideo = createMockPlayer(0);
      videoSetup(testVideo);
      expect(testVideo.loop).toBe(true);
      expect(testVideo.muted).toBe(true);
      expect(testVideo.keepScreenOnWhilePlaying).toBe(false);
      expect(testVideo.bufferOptions).toEqual(PREVIEW_BUFFER_OPTIONS);

      const audioSetup = (useVideoPlayer as jest.Mock).mock.calls[1][1];
      const testAudio = createMockPlayer(0);
      audioSetup(testAudio);
      expect(testAudio.loop).toBe(true);
      expect(testAudio.keepScreenOnWhilePlaying).toBe(false);
      expect(testAudio.bufferOptions).toEqual(PREVIEW_BUFFER_OPTIONS);
    });

    it("useOnRepeatAudioPlayer は useVideoPlayer を 1 回だけ（音声用のみ）呼び出す", () => {
      const audioOnlySong: Song = { ...songWithVideo, video_path: undefined };
      const { result } = renderHook(() =>
        useOnRepeatAudioPlayer(audioOnlySong, true),
      );

      expect(useVideoPlayer).toHaveBeenCalledTimes(1);
      expect(useVideoPlayer).toHaveBeenCalledWith(
        { uri: audioOnlySong.song_path, useCaching: true },
        expect.any(Function),
      );
      expect(result.current.audioPlayer).toBeDefined();
    });
  });

  describe("シーク・再生・プリロード制御", () => {
    it("duration > 0 のロード済み状態なら即座にシークして再生する", () => {
      renderHook(() => useOnRepeatPlayer(songWithVideo, true));

      expect(mockVideoPlayer.currentTime).toBe(90);
      expect(mockVideoPlayer.play).toHaveBeenCalled();
    });

    it("duration === 0 の初期状態から sourceLoad イベント発火でシーク＆再生する", () => {
      const videoInst = createMockPlayer(0);
      const audioInst = createMockPlayer(0);
      (useVideoPlayer as jest.Mock)
        .mockReturnValueOnce(videoInst)
        .mockReturnValueOnce(audioInst);

      renderHook(() => useOnRepeatPlayer(songWithVideo, true));

      expect(videoInst.currentTime).toBe(0);
      expect(audioInst.currentTime).toBe(0);
      expect(audioInst.play).not.toHaveBeenCalled();

      act(() => {
        audioInst.duration = 200;
        audioInst._emit("sourceLoad", { duration: 200 });
      });

      expect(videoInst.currentTime).toBe(100);
      expect(audioInst.currentTime).toBe(100);
      expect(videoInst.play).toHaveBeenCalled();
      expect(audioInst.play).toHaveBeenCalled();
    });

    it("statusChange(readyToPlay) フォールバックでシーク＆再生する", () => {
      const videoInst = createMockPlayer(0);
      const audioInst = createMockPlayer(0);
      (useVideoPlayer as jest.Mock)
        .mockReturnValueOnce(videoInst)
        .mockReturnValueOnce(audioInst);

      renderHook(() => useOnRepeatPlayer(songWithVideo, true));

      act(() => {
        audioInst.duration = 240;
        audioInst._emit("statusChange", { status: "readyToPlay" });
      });

      expect(videoInst.currentTime).toBe(120);
      expect(audioInst.currentTime).toBe(120);
      expect(videoInst.play).toHaveBeenCalled();
      expect(audioInst.play).toHaveBeenCalled();
    });

    it("statusChange(error) 時にエラーログを出力し両プレイヤーを pause() する", () => {
      const consoleErrorSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      const videoInst = createMockPlayer(0);
      const audioInst = createMockPlayer(0);
      (useVideoPlayer as jest.Mock)
        .mockReturnValueOnce(videoInst)
        .mockReturnValueOnce(audioInst);

      renderHook(() => useOnRepeatPlayer(songWithVideo, true));
      videoInst.pause.mockClear();
      audioInst.pause.mockClear();

      act(() => {
        audioInst._emit("statusChange", {
          status: "error",
          error: { message: "Network error" },
        });
      });

      expect(consoleErrorSpy).toHaveBeenCalled();
      expect(videoInst.pause).toHaveBeenCalled();
      expect(audioInst.pause).toHaveBeenCalled();
      consoleErrorSpy.mockRestore();
    });

    it("isVisible=false, isPreloading=true ではソースをセットしてシークのみ行い再生しない", () => {
      renderHook(() => useOnRepeatPlayer(songWithVideo, false, true));

      expect(useVideoPlayer).toHaveBeenCalledWith(
        { uri: songWithVideo.video_path, useCaching: true },
        expect.any(Function),
      );
      expect(mockVideoPlayer.currentTime).toBe(90);
      expect(mockVideoPlayer.play).not.toHaveBeenCalled();
    });

    it("Preloading から Visible に遷移した際、即座に再生が開始される", () => {
      const { rerender } = renderHook(
        ({ isVisible, isPreloading }: { isVisible: boolean; isPreloading: boolean }) =>
          useOnRepeatPlayer(songWithVideo, isVisible, isPreloading),
        { initialProps: { isVisible: false, isPreloading: true } },
      );

      expect(mockVideoPlayer.currentTime).toBe(90);
      expect(mockVideoPlayer.play).not.toHaveBeenCalled();

      rerender({ isVisible: true, isPreloading: true });
      expect(mockVideoPlayer.play).toHaveBeenCalled();
    });

    it("background / inactive 遷移時に両プレイヤーを pause() し、active 復帰時に再開する", () => {
      const videoInst = createMockPlayer(180);
      const audioInst = createMockPlayer(180);
      (useVideoPlayer as jest.Mock).mockImplementation((source: any) =>
        source?.uri === songWithVideo.video_path ? videoInst : audioInst,
      );

      renderHook(() => useOnRepeatPlayer(songWithVideo, true));
      videoInst.play.mockClear();
      audioInst.play.mockClear();
      videoInst.pause.mockClear();
      audioInst.pause.mockClear();

      act(() => {
        appStateListeners.forEach((cb) => cb("background"));
      });
      expect(videoInst.pause).toHaveBeenCalled();
      expect(audioInst.pause).toHaveBeenCalled();

      act(() => {
        appStateListeners.forEach((cb) => cb("active"));
      });
      expect(videoInst.play).toHaveBeenCalled();
      expect(audioInst.play).toHaveBeenCalled();
    });

    it("一度シークした後は isVisible が切り替わっても再シークしない", () => {
      let currentTime = 0;
      const setCurrentTime = jest.fn((val) => {
        currentTime = val;
      });
      Object.defineProperty(mockVideoPlayer, "currentTime", {
        get: () => currentTime,
        set: setCurrentTime,
        configurable: true,
      });

      const { rerender } = renderHook(
        ({ isVisible }: { isVisible: boolean }) =>
          useOnRepeatPlayer(songWithVideo, isVisible),
        { initialProps: { isVisible: true } },
      );

      expect(currentTime).toBe(90);
      expect(setCurrentTime).toHaveBeenCalledTimes(2);

      currentTime = 100;
      setCurrentTime.mockClear();

      rerender({ isVisible: false });
      rerender({ isVisible: true });

      expect(setCurrentTime).not.toHaveBeenCalled();
      expect(currentTime).toBe(100);
    });

    it("song.id が変わった場合、hasSeekedRef がリセットされ新しくシークする", () => {
      const { rerender } = renderHook(
        ({ song }: { song: Song }) => useOnRepeatPlayer(song, true),
        { initialProps: { song: songWithVideo } },
      );

      expect(mockVideoPlayer.currentTime).toBe(90);
      mockVideoPlayer.currentTime = 120;

      const newSong: Song = { ...songWithVideo, id: "2", title: "New Song" };
      rerender({ song: newSong });

      expect(mockVideoPlayer.currentTime).toBe(90);
    });

    it("player オブジェクトと hasVideo フラグを返す", () => {
      const { result } = renderHook(() => useOnRepeatPlayer(songWithVideo, true));
      expect(result.current.player).toBeDefined();
      expect(result.current.hasVideo).toBe(true);
    });
  });
});
