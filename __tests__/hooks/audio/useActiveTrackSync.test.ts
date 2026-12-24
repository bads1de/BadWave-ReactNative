import React from "react";
import { renderHook, act, waitFor } from "@testing-library/react-native";
import {
  useActiveTrackSync,
  PLAY_COUNT_DEBOUNCE_MS,
} from "@/hooks/audio/useActiveTrackSync";

jest.mock("@rntp/player", () => ({
  useActiveMediaItem: jest.fn(),
  useIsPlaying: jest.fn(() => true),
}));

jest.mock("@/hooks/audio/useOnPlay", () => ({
  __esModule: true,
  default: jest.fn(),
}));

const mockGetLocalSongById = jest.fn();
jest.mock("@/actions/song/getLocalSongById", () => ({
  __esModule: true,
  default: (...args: unknown[]) => mockGetLocalSongById(...args),
}));

const mockSetCurrentSong = jest.fn();
jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn((selector: (s: any) => any) =>
    selector({ setCurrentSong: mockSetCurrentSong }),
  ),
}));

const mockSetQueueState = jest.fn();
let mockQueueSongMap: Record<string, any> = {};
jest.mock("@/hooks/audio/TrackPlayer/useQueueStore", () => ({
  useQueueStore: jest.fn((selector: (s: any) => any) =>
    selector({
      setQueueState: mockSetQueueState,
      songMap: mockQueueSongMap,
    }),
  ),
}));

const TrackPlayer = require("@rntp/player");
const useOnPlay = require("@/hooks/audio/useOnPlay").default;

describe("useActiveTrackSync", () => {
  const song1 = {
    id: "song-1",
    user_id: "u1",
    title: "Song 1",
    author: "Artist 1",
    song_path: "https://example.com/1.mp3",
    image_path: "https://example.com/1.jpg",
    created_at: "2024-01-01",
  } as any;
  const song2 = { ...song1, id: "song-2", title: "Song 2" } as any;
  const song3 = { ...song1, id: "song-3", title: "Song 3" } as any;
  const songMap = { "song-1": song1, "song-2": song2, "song-3": song3 };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockQueueSongMap = {};
    mockGetLocalSongById.mockResolvedValue(null);
    TrackPlayer.useActiveMediaItem.mockReturnValue(null);
    TrackPlayer.useIsPlaying.mockReturnValue(true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("StrictMode 環境でもトラック変更時に UI は即同期し、onPlay は 3 秒後に 1 回呼ばれる", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender } = renderHook(
      ({ map }: { map?: Record<string, any> }) => useActiveTrackSync(map),
      {
        initialProps: { map: songMap },
        wrapper: ({ children }: { children: React.ReactNode }) =>
          React.createElement(React.StrictMode, null, children),
      },
    );

    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender({ map: songMap });
    });

    expect(mockSetCurrentSong).toHaveBeenCalledWith(song1);
    expect(mockSetQueueState).toHaveBeenCalled();
    expect(mockOnPlay).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS - 1);
    });
    expect(mockOnPlay).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(mockOnPlay).toHaveBeenCalledTimes(1);
    expect(mockOnPlay).toHaveBeenCalledWith("song-1");
  });

  it("引数の songMap にない曲は useQueueStore.songMap から解決する", () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);
    mockQueueSongMap = { "song-2": song2 };

    TrackPlayer.useActiveMediaItem.mockReturnValue({ mediaId: "song-2" });

    renderHook(() => useActiveTrackSync({}));

    expect(mockSetCurrentSong).toHaveBeenCalledWith(song2);
    expect(mockGetLocalSongById).not.toHaveBeenCalled();
  });

  it("アプリ再起動後などで JS 側 songMap が空のときは SQLite (getLocalSongById) から補完する", async () => {
    jest.useRealTimers();
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);
    mockQueueSongMap = {};
    mockGetLocalSongById.mockResolvedValue(song3);

    TrackPlayer.useActiveMediaItem.mockReturnValue({ mediaId: "song-3" });

    renderHook(() => useActiveTrackSync({}));

    await waitFor(() => {
      expect(mockGetLocalSongById).toHaveBeenCalledWith("song-3");
      expect(mockSetCurrentSong).toHaveBeenCalledWith(song3);
    });
  });

  it("初期マウント時に既に存在する activeTrack は 3 秒経過しても onPlay を呼ばない", () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    TrackPlayer.useActiveMediaItem.mockReturnValue({
      mediaId: "song-1",
    });

    renderHook(() => useActiveTrackSync(songMap));

    expect(mockSetCurrentSong).toHaveBeenCalledWith(song1);
    act(() => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS + 1000);
    });
    expect(mockOnPlay).not.toHaveBeenCalled();
  });

  it("3 秒未満の連続スキップでは途中の曲をキャンセルし最後の曲だけ onPlay を呼ぶ", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender } = renderHook(() => useActiveTrackSync(songMap));

    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
      activeTrack = { mediaId: "song-2" };
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(1500);
      activeTrack = { mediaId: "song-3" };
      rerender(undefined);
    });

    expect(mockOnPlay).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });

    expect(mockOnPlay).toHaveBeenCalledTimes(1);
    expect(mockOnPlay).toHaveBeenCalledWith("song-3");
  });

  it("初期トラックから別曲へスキップ後、初期トラックへ戻って 3 秒再生した場合は onPlay を呼ぶ", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = { mediaId: "song-1" };
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender } = renderHook(() => useActiveTrackSync(songMap));

    act(() => {
      activeTrack = { mediaId: "song-2" };
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });

    expect(mockOnPlay).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });

    expect(mockOnPlay).toHaveBeenCalledTimes(1);
    expect(mockOnPlay).toHaveBeenCalledWith("song-1");
  });

  it("3 秒経過前にアンマウントされた場合、タイマーがクリアされ onPlay を呼ばない", () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender, unmount } = renderHook(() => useActiveTrackSync(songMap));

    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    act(() => {
      unmount();
    });
    act(() => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });

    expect(mockOnPlay).not.toHaveBeenCalled();
  });

  it("一時停止中は 3 秒経過しても onPlay を呼ばず、再開後 3 秒再生したときのみ呼ぶ", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    let isPlaying = true;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);
    TrackPlayer.useIsPlaying.mockImplementation(() => isPlaying);

    const { rerender } = renderHook(() => useActiveTrackSync(songMap));

    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
      isPlaying = false;
      rerender(undefined);
    });
    act(() => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS + 1000);
    });
    expect(mockOnPlay).not.toHaveBeenCalled();

    act(() => {
      isPlaying = true;
      rerender(undefined);
    });
    await act(async () => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });
    expect(mockOnPlay).toHaveBeenCalledTimes(1);
    expect(mockOnPlay).toHaveBeenCalledWith("song-1");
  });

  it("activeTrack が null になった後に同一曲を再再生すると UI 同期と onPlay が再実行される", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender } = renderHook(() => useActiveTrackSync(songMap));

    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });
    await act(async () => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });
    expect(mockSetCurrentSong).toHaveBeenCalledTimes(1);
    expect(mockOnPlay).toHaveBeenCalledTimes(1);

    // キューリセット等で null に遷移
    act(() => {
      activeTrack = null;
      rerender(undefined);
    });

    // 同一曲を再再生
    act(() => {
      activeTrack = { mediaId: "song-1" };
      rerender(undefined);
    });
    expect(mockSetCurrentSong).toHaveBeenCalledTimes(2);
    expect(mockSetQueueState).toHaveBeenCalledTimes(2);

    await act(async () => {
      jest.advanceTimersByTime(PLAY_COUNT_DEBOUNCE_MS);
    });
    expect(mockOnPlay).toHaveBeenCalledTimes(2);
  });
});
