import React from "react";
import { AppState, AppStateStatus } from "react-native";
import { render, fireEvent, act } from "@testing-library/react-native";
import Player from "@/components/player/Player";
import { PREVIEW_BUFFER_OPTIONS } from "@/lib/audio/videoPlayerConfig";

// @rntp/player (v5) のモック
jest.mock("@rntp/player");

// RepeatModeをインポート
const { RepeatMode } = require("@rntp/player");

// モックの設定
jest.mock("expo-image", () => ({
  ImageBackground: "ImageBackground",
}));

jest.mock("@expo/vector-icons", () => ({
  Ionicons: "Ionicons",
}));

jest.mock("expo-linear-gradient", () => ({
  LinearGradient: "LinearGradient",
}));

const mockVideoPlayerInstance = {
  muted: false,
  loop: false,
  keepScreenOnWhilePlaying: true,
  bufferOptions: {},
  play: jest.fn(),
  pause: jest.fn(),
};
jest.mock("expo-video", () => ({
  VideoView: "VideoView",
  useVideoPlayer: jest.fn((_source: any, setup?: (p: any) => void) => {
    if (setup) setup(mockVideoPlayerInstance);
    return mockVideoPlayerInstance;
  }),
}));

jest.mock("@react-native-community/slider", () => "Slider");

jest.mock("@/components/player/NextSong", () => "NextSong");
const mockLyric = jest.fn((props: any) => {
  const React = require("react");
  const { View } = require("react-native");
  return React.createElement(View, { testID: props.testID });
});
jest.mock("@/components/player/lyric", () => ({
  __esModule: true,
  default: (props: any) => mockLyric(props),
}));
const mockPlayerProgress = jest.fn((props: any) => {
  const React = require("react");
  const { View } = require("react-native");
  return React.createElement(View, {
    testID: "seek-slider",
    onSlidingComplete: props.onSeek,
  });
});
jest.mock("@/components/player/PlayerProgress", () => ({
  __esModule: true,
  default: (props: any) => mockPlayerProgress(props),
}));
jest.mock("@/components/common/LikeButton", () => ({
  __esModule: true,
  default: "LikeButton",
}));
jest.mock("@/components/playlist/AddPlaylist", () => ({
  __esModule: true,
  default: "AddPlaylist",
}));
jest.mock("@/components/onRepeat/OnRepeat", () => ({
  __esModule: true,
  default: "OnRepeat",
}));
const mockUseGetLocalSongById = jest.fn((_songId?: string) => ({
  data: null as { lyrics?: string } | null,
}));
jest.mock("@/hooks/data/useGetLocalSongById", () => ({
  useGetLocalSongById: (songId?: string) => mockUseGetLocalSongById(songId),
}));

jest.mock("@/components/common/MarqueeText", () => {
  const React = require("react");
  const { Text } = require("react-native");
  return {
    __esModule: true,
    default: ({ text }: any) => React.createElement(Text, null, text),
  };
});

describe("Player", () => {
  // テスト用のモックデータ
  const mockSong = {
    id: "song1",
    user_id: "user1",
    title: "テスト曲",
    author: "テストアーティスト",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    video_path: undefined,
    lyrics: undefined,
    created_at: "2024-01-01",
  };

  // テスト用のモックプロップス
  const mockProps = {
    isPlaying: false,
    currentSong: mockSong,
    position: 30000, // 30秒
    duration: 180000, // 3分
    onPlayPause: jest.fn(),
    onNext: jest.fn(),
    onPrev: jest.fn(),
    onSeek: jest.fn(),
    onClose: jest.fn(),
    repeatMode: RepeatMode.Off,
    setRepeatMode: jest.fn(),
    shuffle: false,
    setShuffle: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseGetLocalSongById.mockReturnValue({ data: null });
    mockVideoPlayerInstance.muted = false;
    mockVideoPlayerInstance.loop = false;
    mockVideoPlayerInstance.keepScreenOnWhilePlaying = true;
    mockVideoPlayerInstance.bufferOptions = {};
  });

  it("正しく曲情報を表示する", () => {
    const { getByText } = render(<Player {...mockProps} />);

    expect(getByText("テスト曲")).toBeTruthy();
    expect(getByText("テストアーティスト")).toBeTruthy();
  });

  it("再生/一時停止ボタンをタップすると適切な関数が呼ばれる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("play-pause-button"));

    expect(mockProps.onPlayPause).toHaveBeenCalledTimes(1);
  });

  it("次へボタンをタップすると適切な関数が呼ばれる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("next-button"));

    expect(mockProps.onNext).toHaveBeenCalledTimes(1);
  });

  it("前へボタンをタップすると適切な関数が呼ばれる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("prev-button"));

    expect(mockProps.onPrev).toHaveBeenCalledTimes(1);
  });

  it("閉じるボタンをタップすると適切な関数が呼ばれる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("close-button"));

    expect(mockProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("シャッフルボタンをタップするとシャッフル状態が切り替わる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("shuffle-button"));

    expect(mockProps.setShuffle).toHaveBeenCalledWith(!mockProps.shuffle);
  });

  it("リピートボタンをタップするとリピートモードが切り替わる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    fireEvent.press(getByTestId("repeat-button"));

    // RepeatMode.Off から RepeatMode.One に切り替わる
    expect(mockProps.setRepeatMode).toHaveBeenCalledWith(RepeatMode.One);
  });

  it("スライダーを操作すると適切な関数が呼ばれる", () => {
    const { getByTestId } = render(<Player {...mockProps} />);

    // スライダーの値変更をシミュレート
    fireEvent(getByTestId("seek-slider"), "onSlidingComplete", 60000); // 1分

    expect(mockProps.onSeek).toHaveBeenCalledWith(60000);
  });

  it("ビデオパスがある場合はビデオコンポーネントをレンダリングする", () => {
    const songWithVideo = {
      ...mockSong,
      video_path: "https://example.com/video.mp4",
    };

    const propsWithVideo = {
      ...mockProps,
      currentSong: songWithVideo,
    };

    const { getByTestId } = render(<Player {...propsWithVideo} />);

    expect(getByTestId("background-video")).toBeTruthy();
  });

  it("歌詞がある場合は歌詞コンポーネントをレンダリングする", () => {
    const songWithLyrics = {
      ...mockSong,
      lyrics: "テスト歌詞",
    };

    const propsWithLyrics = {
      ...mockProps,
      currentSong: songWithLyrics,
    };

    const { getByTestId } = render(<Player {...propsWithLyrics} />);

    expect(getByTestId("lyrics-component")).toBeTruthy();
  });

  it("ビデオパスがない曲では useVideoPlayer を呼び出さない", () => {
    const { useVideoPlayer } = require("expo-video");
    render(<Player {...mockProps} />);
    expect(useVideoPlayer).not.toHaveBeenCalled();
  });

  it("ビデオパスがある曲では useVideoPlayer を呼び出す", () => {
    const { useVideoPlayer } = require("expo-video");
    const songWithVideo = {
      ...mockSong,
      video_path: "https://example.com/video.mp4",
    };

    render(<Player {...mockProps} currentSong={songWithVideo} />);
    expect(useVideoPlayer).toHaveBeenCalledWith(
      { uri: "https://example.com/video.mp4", useCaching: true },
      expect.any(Function),
    );
  });

  it("isPlaying=false では VideoBackground が pause() され、keepScreenOnWhilePlaying=false と bufferOptions が設定される", () => {
    const songWithVideo = {
      ...mockSong,
      video_path: "https://example.com/video.mp4",
    };

    render(
      <Player {...mockProps} currentSong={songWithVideo} isPlaying={false} />,
    );

    expect(mockVideoPlayerInstance.muted).toBe(true);
    expect(mockVideoPlayerInstance.loop).toBe(true);
    expect(mockVideoPlayerInstance.keepScreenOnWhilePlaying).toBe(false);
    expect(mockVideoPlayerInstance.bufferOptions).toEqual(
      PREVIEW_BUFFER_OPTIONS,
    );
    expect(mockVideoPlayerInstance.pause).toHaveBeenCalled();
    expect(mockVideoPlayerInstance.play).not.toHaveBeenCalled();
  });

  it("isPlaying=true & active で play() し、background 遷移で pause() する", () => {
    const appStateListeners: Array<(state: AppStateStatus) => void> = [];
    const initialAppState = AppState.currentState;
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
      configurable: true,
    });
    const spy = jest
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

    const songWithVideo = {
      ...mockSong,
      video_path: "https://example.com/video.mp4",
    };

    render(
      <Player {...mockProps} currentSong={songWithVideo} isPlaying={true} />,
    );
    expect(mockVideoPlayerInstance.play).toHaveBeenCalled();

    mockVideoPlayerInstance.pause.mockClear();
    act(() => {
      appStateListeners.forEach((cb) => cb("background"));
    });
    expect(mockVideoPlayerInstance.pause).toHaveBeenCalled();

    spy.mockRestore();
    Object.defineProperty(AppState, "currentState", {
      value: initialAppState,
      writable: true,
      configurable: true,
    });
  });

  it("isActive=false（OnRepeatPlayer 被覆時）では VideoBackground をアンマウントし、PlayerProgress/Lyric へ非アクティブを伝播する", () => {
    const { useVideoPlayer } = require("expo-video");
    const songWithVideoAndLyrics = {
      ...mockSong,
      video_path: "https://example.com/video.mp4",
      lyrics: "テスト歌詞",
    };

    const { queryByTestId } = render(
      <Player
        {...mockProps}
        currentSong={songWithVideoAndLyrics}
        isPlaying={true}
        isActive={false}
      />,
    );

    expect(queryByTestId("background-video")).toBeNull();
    expect(useVideoPlayer).not.toHaveBeenCalled();
    expect(mockPlayerProgress).toHaveBeenCalledWith(
      expect.objectContaining({ isActive: false, isPlaying: true }),
    );
    expect(mockLyric).toHaveBeenCalledWith(
      expect.objectContaining({ isCurrentTrack: false }),
    );
  });

  describe("歌詞の単曲遅延取得（T2-7）", () => {
    it("currentSong.lyrics が undefined のとき useGetLocalSongById(id) で取得し Lyric を表示する", () => {
      mockUseGetLocalSongById.mockReturnValue({
        data: { lyrics: "遅延取得した歌詞" },
      });

      const { getByTestId } = render(<Player {...mockProps} />);

      expect(mockUseGetLocalSongById).toHaveBeenCalledWith("song1");
      expect(getByTestId("lyrics-component")).toBeTruthy();
      expect(mockLyric).toHaveBeenCalledWith(
        expect.objectContaining({
          lyrics: "遅延取得した歌詞",
          songTitle: "テスト曲",
          artistName: "テストアーティスト",
          isCurrentTrack: true,
        }),
      );
    });

    it("currentSong.lyrics が既にあるときは useGetLocalSongById(undefined) を呼び出し初期歌詞を表示する", () => {
      const songWithLyrics = {
        ...mockSong,
        lyrics: "既存の歌詞",
      };

      const { getByTestId } = render(
        <Player {...mockProps} currentSong={songWithLyrics} />,
      );

      expect(mockUseGetLocalSongById).toHaveBeenCalledWith(undefined);
      expect(getByTestId("lyrics-component")).toBeTruthy();
      expect(mockLyric).toHaveBeenCalledWith(
        expect.objectContaining({
          lyrics: "既存の歌詞",
        }),
      );
    });

    it("currentSong.lyrics が undefined かつ DB 取得結果に歌詞がない場合は Lyric をレンダリングしない", () => {
      mockUseGetLocalSongById.mockReturnValue({ data: null });

      const { queryByTestId, rerender } = render(<Player {...mockProps} />);
      expect(queryByTestId("lyrics-component")).toBeNull();

      mockUseGetLocalSongById.mockReturnValue({ data: { lyrics: undefined } });
      rerender(<Player {...mockProps} isPlaying={true} />);
      expect(queryByTestId("lyrics-component")).toBeNull();
    });

    it("isActive=false のとき遅延取得された歌詞にも isCurrentTrack=false が渡る", () => {
      mockUseGetLocalSongById.mockReturnValue({
        data: { lyrics: "遅延取得した歌詞" },
      });

      render(<Player {...mockProps} isActive={false} />);

      expect(mockLyric).toHaveBeenCalledWith(
        expect.objectContaining({
          lyrics: "遅延取得した歌詞",
          isCurrentTrack: false,
        }),
      );
    });
  });
});
