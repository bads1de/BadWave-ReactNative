import { renderHook, act } from "@testing-library/react-native";
import { AppState, AppStateStatus } from "react-native";
import TrackPlayer, { Event } from "@rntp/player";
import {
  usePlaybackProgress,
  notifyPlaybackSeek,
} from "@/hooks/audio/usePlaybackProgress";

describe("usePlaybackProgress", () => {
  let appStateListeners: Array<(state: AppStateStatus) => void>;
  let eventHandlers: Record<string, Array<(payload?: any) => void>>;
  let addEventListenerSpy: jest.SpyInstance;
  const initialAppState = AppState.currentState;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    appStateListeners = [];
    eventHandlers = {};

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

    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 10,
      duration: 180,
      buffered: 20,
    });

    (TrackPlayer.addEventListener as jest.Mock).mockImplementation(
      (event: string, listener: (payload?: any) => void) => {
        if (!eventHandlers[event]) eventHandlers[event] = [];
        eventHandlers[event].push(listener);
        return {
          remove: jest.fn(() => {
            const list = eventHandlers[event];
            if (!list) return;
            const idx = list.indexOf(listener);
            if (idx !== -1) list.splice(idx, 1);
          }),
        };
      },
    );
  });

  afterEach(() => {
    addEventListenerSpy.mockRestore();
    Object.defineProperty(AppState, "currentState", {
      value: initialAppState,
      writable: true,
      configurable: true,
    });
    jest.useRealTimers();
  });

  it("enabled=true, isPlaying=false では初回のみ getProgress() を呼び、時間経過してもポーリングしない", () => {
    const { result } = renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: false }),
    );

    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);
    expect(result.current.position).toBe(10);
    expect(result.current.duration).toBe(180);

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);
  });

  it("enabled=false では初期 getProgress() もポーリングも一切呼ばれない", () => {
    const { result } = renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: false, isPlaying: true }),
    );

    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();
    expect(result.current.position).toBe(0);
    expect(result.current.duration).toBe(0);

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();
  });

  it("enabled=true, isPlaying=true, active では intervalMs 間隔でポーリングされる", () => {
    const { result } = renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: true }),
    );

    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);

    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 10.2,
      duration: 180,
      buffered: 20,
    });

    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(2);
    expect(result.current.position).toBe(10.2);

    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(4);
  });

  it("background / inactive 遷移でポーリングが完全停止し、active 復帰で 1 回同期・再開される", () => {
    renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: true }),
    );
    (TrackPlayer.getProgress as jest.Mock).mockClear();

    act(() => {
      appStateListeners.forEach((cb) => cb("background"));
    });
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();

    act(() => {
      appStateListeners.forEach((cb) => cb("inactive"));
    });
    act(() => {
      jest.advanceTimersByTime(10000);
    });
    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();

    act(() => {
      appStateListeners.forEach((cb) => cb("active"));
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(2);
  });

  it("isPlaying が true → false に遷移すると即ポーリング停止する", () => {
    const { rerender } = renderHook(
      ({ isPlaying }: { isPlaying: boolean }) =>
        usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying }),
      { initialProps: { isPlaying: true } },
    );

    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(2);

    rerender({ isPlaying: false });
    (TrackPlayer.getProgress as jest.Mock).mockClear();

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();
  });

  it("IsPlayingChanged / PlaybackStateChanged / MediaItemTransition 発火時に 1 回同期する", () => {
    renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: false }),
    );
    (TrackPlayer.getProgress as jest.Mock).mockClear();

    act(() => {
      eventHandlers[Event.IsPlayingChanged]?.forEach((cb) =>
        cb({ playing: false }),
      );
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);

    act(() => {
      eventHandlers[Event.PlaybackStateChanged]?.forEach((cb) =>
        cb({ state: "ready" }),
      );
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(2);

    act(() => {
      eventHandlers[Event.MediaItemTransition]?.forEach((cb) => cb({}));
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(3);
  });

  it("一時停止中に notifyPlaybackSeek / syncProgress を呼ぶと即座に楽観更新される", () => {
    const { result } = renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: false }),
    );

    expect(result.current.position).toBe(10);

    act(() => {
      notifyPlaybackSeek(45);
    });
    expect(result.current.position).toBe(45);

    act(() => {
      result.current.syncProgress(90);
    });
    expect(result.current.position).toBe(90);
  });

  it("enabled が false → true に遷移した際（一時停止中でも）非同期に 1 回同期される", () => {
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        usePlaybackProgress({ intervalMs: 200, enabled, isPlaying: false }),
      { initialProps: { enabled: false } },
    );

    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();
    expect(result.current.position).toBe(0);

    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 33,
      duration: 180,
      buffered: 60,
    });

    rerender({ enabled: true });

    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);
    expect(result.current.position).toBe(33);
  });

  it("TrackPlayer.getProgress() が例外を投げても 0 に安全フォールバックする", () => {
    (TrackPlayer.getProgress as jest.Mock).mockImplementation(() => {
      throw new Error("Player not initialized");
    });

    const { result } = renderHook(() =>
      usePlaybackProgress({ intervalMs: 200, enabled: true, isPlaying: false }),
    );

    expect(result.current.position).toBe(0);
    expect(result.current.duration).toBe(0);
    expect(result.current.buffered).toBe(0);
  });
});
