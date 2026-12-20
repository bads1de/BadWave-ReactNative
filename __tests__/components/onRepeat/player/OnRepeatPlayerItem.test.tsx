import React from "react";
import { render, fireEvent } from "@testing-library/react-native";
import OnRepeatPlayerItem from "@/components/onRepeat/player/OnRepeatPlayerItem";
import {
  useOnRepeatPlayer,
  useOnRepeatAudioPlayer,
} from "@/hooks/audio/useOnRepeatPlayer";
import Song from "@/types";

jest.mock("expo-video", () => ({
  VideoView: "VideoView",
  useVideoPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    loop: false,
  })),
}));

jest.mock("@/hooks/audio/useOnRepeatPlayer", () => ({
  useOnRepeatPlayer: jest.fn(() => ({
    player: { play: jest.fn(), pause: jest.fn() },
    audioPlayer: { play: jest.fn(), pause: jest.fn() },
    hasVideo: true,
  })),
  useOnRepeatAudioPlayer: jest.fn(() => ({
    audioPlayer: { play: jest.fn(), pause: jest.fn() },
  })),
}));

jest.mock("@/components/onRepeat/player/OnRepeatPlayerControls", () => {
  const { TouchableOpacity, Text } = require("react-native");
  return ({ onPlayFull }: { onPlayFull?: () => void }) => (
    <TouchableOpacity testID="on-repeat-player-controls" onPress={onPlayFull}>
      <Text>Play Full</Text>
    </TouchableOpacity>
  );
});

describe("OnRepeatPlayerItem", () => {
  const mockSongWithVideo: Song = {
    id: "1",
    title: "Test Song",
    author: "Test Artist",
    image_path: "https://example.com/image.jpg",
    song_path: "https://example.com/song.mp3",
    video_path: "https://example.com/video.mp4",
    user_id: "user1",
    created_at: "2024-01-01",
  };

  const mockSongAudioOnly: Song = {
    ...mockSongWithVideo,
    id: "2",
    video_path: undefined,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("基本的なレンダリング", () => {
    it("曲のタイトルとアーティスト名を表示する", () => {
      const { getByText } = render(
        <OnRepeatPlayerItem song={mockSongWithVideo} isVisible={true} />,
      );
      expect(getByText("Test Song")).toBeTruthy();
      expect(getByText("Test Artist")).toBeTruthy();
    });
  });

  describe("プレイヤーマウント最小化と memo 比較", () => {
    it("isVisible=false, isPreloading=false では動画・音声プレイヤーフックを一切呼ばない", () => {
      const { UNSAFE_queryByType } = render(
        <OnRepeatPlayerItem
          song={mockSongWithVideo}
          isVisible={false}
          isPreloading={false}
        />,
      );

      expect(useOnRepeatPlayer).not.toHaveBeenCalled();
      expect(useOnRepeatAudioPlayer).not.toHaveBeenCalled();
      expect(UNSAFE_queryByType("VideoView" as any)).toBeNull();
    });

    it("isPreloading が false → true → false に遷移したとき memo が更新を許可して起動・解放する", () => {
      const { rerender, UNSAFE_queryByType } = render(
        <OnRepeatPlayerItem
          song={mockSongWithVideo}
          isVisible={false}
          isPreloading={false}
        />,
      );
      expect(useOnRepeatPlayer).not.toHaveBeenCalled();

      rerender(
        <OnRepeatPlayerItem
          song={mockSongWithVideo}
          isVisible={false}
          isPreloading={true}
        />,
      );
      expect(useOnRepeatPlayer).toHaveBeenCalledTimes(1);
      expect(UNSAFE_queryByType("VideoView" as any)).toBeTruthy();

      rerender(
        <OnRepeatPlayerItem
          song={mockSongWithVideo}
          isVisible={false}
          isPreloading={false}
        />,
      );
      expect(UNSAFE_queryByType("VideoView" as any)).toBeNull();
    });

    it("動画なしの曲で表示中のときは useOnRepeatAudioPlayer のみ呼び、VideoView を描画しない", () => {
      const { UNSAFE_queryByType } = render(
        <OnRepeatPlayerItem
          song={mockSongAudioOnly}
          isVisible={true}
          isPreloading={true}
        />,
      );

      expect(useOnRepeatPlayer).not.toHaveBeenCalled();
      expect(useOnRepeatAudioPlayer).toHaveBeenCalledTimes(1);
      expect(UNSAFE_queryByType("VideoView" as any)).toBeNull();
    });
  });

  describe("コントロールボタン", () => {
    it("OnRepeatPlayerControls を表示し、押下時に onPlayFull(song) を呼び出す", () => {
      const onPlayFull = jest.fn();
      const { getByTestId } = render(
        <OnRepeatPlayerItem
          song={mockSongWithVideo}
          isVisible={true}
          onPlayFull={onPlayFull}
        />,
      );

      const controls = getByTestId("on-repeat-player-controls");
      expect(controls).toBeTruthy();
      fireEvent.press(controls);
      expect(onPlayFull).toHaveBeenCalledWith(mockSongWithVideo);
    });
  });
});
