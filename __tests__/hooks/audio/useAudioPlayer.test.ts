import { renderHook, act } from "@testing-library/react-native";
import { useAudioPlayer, usePlayControls } from "@/hooks/audio/useAudioPlayer";
import { PLAY_COUNT_DEBOUNCE_MS } from "@/hooks/audio/useActiveTrackSync";

jest.mock("@rntp/player", () => ({
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  getActiveMediaItemIndex: jest.fn(() => null),
  Event: {
    MediaItemTransition: "event.media-item-transition",
    IsPlayingChanged: "event.is-playing-changed",
    PlaybackStateChanged: "event.playback-state-changed",
  },
  RepeatMode: {
    Off: "off",
    One: "one",
    All: "all",
  },
  useActiveMediaItem: jest.fn(),
  useIsPlaying: jest.fn(),
  useProgress: jest.fn(),
  isPlaying: jest.fn(),
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(),
  skipToNext: jest.fn(),
  skipToPrevious: jest.fn(),
  setRepeatMode: jest.fn(),
}));

jest.mock("@/hooks/audio/useOnPlay", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("@/hooks/stores/useAudioStore", () => {
  const useAudioStoreMock = Object.assign(jest.fn(), {
    getState: jest.fn(),
  });
  return {
    useAudioStore: useAudioStoreMock,
    useAudioActions: jest.fn(),
  };
});

jest.mock("@/hooks/audio/TrackPlayer", () => ({
  usePlayerState: jest.fn(),
  useQueueOperations: jest.fn(),
  logError: jest.fn(),
  safeAsyncOperation: jest.fn((fn) => fn()),
}));

jest.mock("@/services/PlayerService", () => ({
  ensurePlayerSetup: jest.fn().mockResolvedValue(true),
}));

const TrackPlayer = require("@rntp/player");
const useOnPlay = require("@/hooks/audio/useOnPlay").default;
const {
  useAudioStore,
  useAudioActions,
} = require("@/hooks/stores/useAudioStore");
const {
  usePlayerState,
  useQueueOperations,
} = require("@/hooks/audio/TrackPlayer");

describe("useAudioPlayer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    TrackPlayer.useIsPlaying.mockReturnValue(false);
    TrackPlayer.useActiveMediaItem.mockReturnValue(null);
    TrackPlayer.useProgress.mockReturnValue({ position: 0, duration: 180 });
    const defaultStoreState = {
      currentSong: null,
      repeatMode: 0,
      shuffle: false,
      setCurrentSong: jest.fn(),
      setRepeatMode: jest.fn(),
      setShuffle: jest.fn(),
    };
    useAudioStore.getState.mockReturnValue(defaultStoreState);
    useAudioStore.mockImplementation((selector: (state: any) => unknown) =>
      selector(defaultStoreState),
    );
    useAudioActions.mockReturnValue({
      updateCurrentSongAndState: jest.fn(),
    });
    usePlayerState.mockReturnValue({
      songMap: {},
    });
    useQueueOperations.mockReturnValue({
      updateQueueWithContext: jest.fn(),
      toggleShuffle: jest.fn(),
      updateQueueState: jest.fn(),
    });
    useOnPlay.mockReturnValue(jest.fn().mockResolvedValue(true));
  });

  it("returns audio player state and controls", () => {
    const { result } = renderHook(() => useAudioPlayer());
    expect(result.current).toHaveProperty("isPlaying");
  });

  it("activeTrack が切り替わったら再生回数を更新する", async () => {
    jest.useFakeTimers();
    try {
      const song = {
        id: "song-1",
        user_id: "user1",
        title: "Song 1",
        author: "Artist 1",
        count: "0",
        like_count: "0",
        song_path: "path/1",
        image_path: "img/1",
        created_at: "2024-01-01",
      };
      const mockOnPlay = jest.fn().mockResolvedValue(true);
      useOnPlay.mockReturnValue(mockOnPlay);

      let activeTrack: any = null;
      TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);
      TrackPlayer.useIsPlaying.mockReturnValue(true);
      usePlayerState.mockReturnValue({
        songMap: { [song.id]: song },
      });

      const { rerender } = renderHook(
        ({ songs }: { songs: typeof song[] }) => useAudioPlayer(songs),
        { initialProps: { songs: [song] } }
      );

      act(() => {
        activeTrack = { mediaId: song.id, extras: { originalSong: song } };
        rerender({ songs: [song] });
      });

      await act(async () => {
        jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
      });

      expect(mockOnPlay).toHaveBeenCalledWith(song.id);
    } finally {
      jest.useRealTimers();
    }
  });

  it("初期 activeTrack は再生回数に加算しない", () => {
    const song = {
      id: "song-1",
      user_id: "user1",
      title: "Song 1",
      author: "Artist 1",
      count: "0",
      like_count: "0",
      song_path: "path/1",
      image_path: "img/1",
      created_at: "2024-01-01",
    };
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    TrackPlayer.useActiveMediaItem.mockReturnValue({
      mediaId: song.id,
      extras: { originalSong: song },
    });
    usePlayerState.mockReturnValue({
      songMap: { [song.id]: song },
    });

    renderHook(() => useAudioPlayer([song]));

    expect(mockOnPlay).not.toHaveBeenCalled();
  });

  it("Strict Mode 相当の再マウント後もトラック切り替えで再生回数を更新する", async () => {
    jest.useFakeTimers();
    try {
      const song = {
        id: "song-strict-1",
        user_id: "user1",
        title: "Song 1",
        author: "Artist 1",
        count: "0",
        like_count: "0",
        song_path: "path/1",
        image_path: "img/1",
        created_at: "2024-01-01",
      };
      const mockOnPlay = jest.fn().mockResolvedValue(true);
      useOnPlay.mockReturnValue(mockOnPlay);

      let activeTrack: any = null;
      TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);
      TrackPlayer.useIsPlaying.mockReturnValue(true);
      usePlayerState.mockReturnValue({
        songMap: { [song.id]: song },
      });

      const React = require("react");
      const { rerender } = renderHook(
        ({ songs }: { songs: typeof song[] }) => useAudioPlayer(songs),
        {
          initialProps: { songs: [song] },
          wrapper: ({ children }: { children: any }) =>
            React.createElement(React.StrictMode, null, children),
        },
      );

      act(() => {
        activeTrack = { mediaId: song.id, extras: { originalSong: song } };
        rerender({ songs: [song] });
      });

      await act(async () => {
        jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
      });

      expect(mockOnPlay).toHaveBeenCalledWith(song.id);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("usePlayControls", () => {
  const mockSongA = {
    id: "song-a",
    user_id: "user1",
    title: "Song A",
    author: "Artist A",
    count: "0",
    like_count: "0",
    song_path: "path/a",
    image_path: "img/a",
    created_at: "2024-01-01",
  };
  const mockSongB = {
    id: "song-b",
    user_id: "user1",
    title: "Song B",
    author: "Artist B",
    count: "0",
    like_count: "0",
    song_path: "path/b",
    image_path: "img/b",
    created_at: "2024-01-02",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const defaultStoreState = {
      currentSong: null,
      repeatMode: 0,
      shuffle: false,
      setCurrentSong: jest.fn(),
      setRepeatMode: jest.fn(),
      setShuffle: jest.fn(),
    };
    useAudioStore.getState.mockReturnValue(defaultStoreState);
    useAudioStore.mockImplementation((selector: (state: any) => unknown) =>
      selector(defaultStoreState),
    );
    useAudioActions.mockReturnValue({
      updateCurrentSongAndState: jest.fn(),
    });
    useQueueOperations.mockReturnValue({
      updateQueueWithContext: jest.fn().mockResolvedValue(true),
      toggleShuffle: jest.fn(),
      updateQueueState: jest.fn(),
    });
    TrackPlayer.isPlaying.mockReturnValue(false);
    TrackPlayer.useIsPlaying.mockReturnValue(false);
  });

  it("useIsPlaying および useAudioStore の currentSong を購読しない", () => {
    renderHook(() => usePlayControls([mockSongA]));

    expect(TrackPlayer.useIsPlaying).not.toHaveBeenCalled();

    const sentinelCurrentSong = { id: "sentinel-song" };
    const mockActionsOnly = {
      currentSong: sentinelCurrentSong,
      setRepeatMode: jest.fn(),
      setShuffle: jest.fn(),
    };
    const selectedValues = useAudioStore.mock.calls.map(([selector]: [Function]) =>
      selector(mockActionsOnly),
    );
    expect(selectedValues).not.toContain(sentinelCurrentSong);
  });

  it("togglePlayPause は実行時に getState().currentSong と TrackPlayer.isPlaying() を参照する", async () => {
    const updateQueueWithContext = jest.fn().mockResolvedValue(true);
    const updateCurrentSongAndState = jest.fn();
    useQueueOperations.mockReturnValue({
      updateQueueWithContext,
      toggleShuffle: jest.fn(),
      updateQueueState: jest.fn(),
    });
    useAudioActions.mockReturnValue({
      updateCurrentSongAndState,
    });

    const { result } = renderHook(() =>
      usePlayControls([mockSongA, mockSongB], "home"),
    );

    // 1. 同一曲が再生中なら pause()
    useAudioStore.getState.mockReturnValue({ currentSong: mockSongA });
    TrackPlayer.isPlaying.mockReturnValue(true);
    await act(async () => {
      await result.current.togglePlayPause(mockSongA);
    });
    expect(TrackPlayer.pause).toHaveBeenCalledTimes(1);

    // 2. 同一曲が停止中なら play()
    TrackPlayer.isPlaying.mockReturnValue(false);
    await act(async () => {
      await result.current.togglePlayPause(mockSongA);
    });
    expect(TrackPlayer.play).toHaveBeenCalledTimes(1);

    // 3. 別曲ならキュー更新と曲状態更新
    await act(async () => {
      await result.current.togglePlayPause(mockSongB);
    });
    expect(updateQueueWithContext).toHaveBeenCalledWith(
      [mockSongA, mockSongB],
      { type: "home", id: undefined },
      1,
    );
    expect(updateCurrentSongAndState).toHaveBeenCalledWith(mockSongB);
  });

  it("togglePlayPause は updateQueueWithContext が false を返したとき currentSong を更新しない", async () => {
    const updateQueueWithContext = jest.fn().mockResolvedValue(false);
    const updateCurrentSongAndState = jest.fn();
    useQueueOperations.mockReturnValue({
      updateQueueWithContext,
      toggleShuffle: jest.fn(),
      updateQueueState: jest.fn(),
    });
    useAudioActions.mockReturnValue({
      updateCurrentSongAndState,
    });

    const { result } = renderHook(() =>
      usePlayControls([mockSongA, mockSongB], "home"),
    );

    let res: boolean | undefined;
    await act(async () => {
      res = await result.current.togglePlayPause(mockSongB);
    });

    expect(res).toBe(false);
    expect(updateCurrentSongAndState).not.toHaveBeenCalled();
  });

  it("togglePlayPause() を引数なしで呼んだとき currentSong の再生・一時停止を切り替える", async () => {
    const { result } = renderHook(() =>
      usePlayControls([mockSongA, mockSongB], "home"),
    );

    // currentSong が null なら何もしない
    useAudioStore.getState.mockReturnValue({ currentSong: null });
    let res: boolean | undefined;
    await act(async () => {
      res = await result.current.togglePlayPause();
    });
    expect(res).toBeUndefined();
    expect(TrackPlayer.play).not.toHaveBeenCalled();
    expect(TrackPlayer.pause).not.toHaveBeenCalled();

    // currentSong が存在し停止中なら play()
    useAudioStore.getState.mockReturnValue({ currentSong: mockSongA });
    TrackPlayer.isPlaying.mockReturnValue(false);
    await act(async () => {
      res = await result.current.togglePlayPause();
    });
    expect(res).toBe(true);
    expect(TrackPlayer.play).toHaveBeenCalledTimes(1);

    // currentSong が存在し再生中なら pause()
    TrackPlayer.isPlaying.mockReturnValue(true);
    await act(async () => {
      res = await result.current.togglePlayPause();
    });
    expect(res).toBe(true);
    expect(TrackPlayer.pause).toHaveBeenCalledTimes(1);
  });

  it("togglePlayPause は songs に存在しない曲を指定された場合 false を返す", async () => {
    const unknownSong = { ...mockSongB, id: "unknown-song" };
    const { result } = renderHook(() => usePlayControls([mockSongA], "home"));

    let res: boolean | undefined;
    await act(async () => {
      res = await result.current.togglePlayPause(unknownSong);
    });

    expect(res).toBe(false);
  });

  it("コールドスタート直後の togglePlayPause は ensurePlayerSetup() 完了を待機してから再生開始する", async () => {
    const { ensurePlayerSetup } = require("@/services/PlayerService");
    const callOrder: string[] = [];
    let resolveSetup!: (value: boolean) => void;

    ensurePlayerSetup.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          callOrder.push("ensurePlayerSetup:start");
          resolveSetup = (val) => {
            callOrder.push("ensurePlayerSetup:resolved");
            resolve(val);
          };
        }),
    );
    const updateQueueWithContext = jest.fn().mockImplementation(async () => {
      callOrder.push("updateQueueWithContext");
      return true;
    });
    useQueueOperations.mockReturnValue({
      updateQueueWithContext,
      toggleShuffle: jest.fn(),
      updateQueueState: jest.fn(),
    });

    const { result } = renderHook(() =>
      usePlayControls([mockSongA, mockSongB], "home"),
    );

    let pendingPromise!: Promise<boolean | undefined>;
    act(() => {
      pendingPromise = result.current.togglePlayPause(mockSongA);
    });

    // ensurePlayerSetup 解決前はキュー更新が走らない
    expect(updateQueueWithContext).not.toHaveBeenCalled();

    await act(async () => {
      resolveSetup(true);
      await pendingPromise;
    });

    expect(callOrder).toEqual([
      "ensurePlayerSetup:start",
      "ensurePlayerSetup:resolved",
      "updateQueueWithContext",
    ]);
  });
});
