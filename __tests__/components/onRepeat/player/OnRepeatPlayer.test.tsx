import React from "react";
import { render, fireEvent, waitFor } from "@testing-library/react-native";
import OnRepeatPlayer from "@/components/onRepeat/player/OnRepeatPlayer";
import { useOnRepeatStore } from "@/hooks/stores/useOnRepeatStore";
import { usePlayControls } from "@/hooks/audio/useAudioPlayer";
import Song from "@/types";

const mockTogglePlayPause = jest.fn().mockResolvedValue(true);

jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  usePlayControls: jest.fn(() => ({
    togglePlayPause: mockTogglePlayPause,
  })),
}));

jest.mock("react-native-toast-message", () => ({
  show: jest.fn(),
}));

jest.mock("@shopify/flash-list", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    FlashList: ({ data, renderItem }: any) => (
      <View testID="flash-list">
        {data.map((item: any, index: number) => (
          <React.Fragment key={item.id}>
            {renderItem({ item, index })}
          </React.Fragment>
        ))}
      </View>
    ),
  };
});

jest.mock("@/components/onRepeat/player/OnRepeatPlayerItem", () => {
  const { View, Text, TouchableOpacity } = require("react-native");
  return ({
    song,
    onPlayFull,
  }: {
    song: Song;
    isVisible: boolean;
    onPlayFull?: (song: Song) => void;
  }) => (
    <View testID={`on-repeat-player-item-${song.id}`}>
      <Text>{song.title}</Text>
      <TouchableOpacity
        testID={`play-full-${song.id}`}
        onPress={() => onPlayFull?.(song)}
      />
    </View>
  );
});

jest.mock("expo-blur", () => {
  const { View } = require("react-native");
  return {
    BlurView: ({ children, ...props }: any) => (
      <View {...props}>{children}</View>
    ),
  };
});

describe("OnRepeatPlayer", () => {
  const mockSongs: Song[] = [
    {
      id: "1",
      user_id: "user1",
      title: "Song 1",
      author: "Artist 1",
      image_path: "https://example.com/image1.jpg",
      song_path: "https://example.com/song1.mp3",
      created_at: "2024-01-01",
    },
    {
      id: "2",
      user_id: "user1",
      title: "Song 2",
      author: "Artist 2",
      image_path: "https://example.com/image2.jpg",
      song_path: "https://example.com/song2.mp3",
      created_at: "2024-01-01",
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    useOnRepeatStore.getState().close();
  });

  describe("表示/非表示", () => {
    it("isVisible が false の場合、何も表示しないこと", () => {
      const { queryByTestId } = render(<OnRepeatPlayer />);
      expect(queryByTestId("on-repeat-player")).toBeNull();
    });

    it("isVisible が true の場合、画面を表示すること", () => {
      useOnRepeatStore.getState().open(mockSongs, 0);

      const { getByTestId } = render(<OnRepeatPlayer />);
      expect(getByTestId("on-repeat-player")).toBeTruthy();
    });
  });

  describe("閉じるボタン", () => {
    it("閉じるボタンを表示すること", () => {
      useOnRepeatStore.getState().open(mockSongs, 0);

      const { getByTestId } = render(<OnRepeatPlayer />);
      expect(getByTestId("close-button")).toBeTruthy();
    });

    it("閉じるボタン押下時に画面が閉じること", () => {
      useOnRepeatStore.getState().open(mockSongs, 0);

      const { getByTestId } = render(<OnRepeatPlayer />);
      fireEvent.press(getByTestId("close-button"));
      expect(useOnRepeatStore.getState().isVisible).toBe(false);
    });
  });

  describe("曲リストの表示と usePlayControls ホイスト", () => {
    it("曲リストを表示し、usePlayControls が親で 1 回のみ呼ばれる", () => {
      useOnRepeatStore.getState().open(mockSongs, 0);

      const { getByText } = render(<OnRepeatPlayer />);
      expect(getByText("Song 1")).toBeTruthy();
      expect(getByText("Song 2")).toBeTruthy();
      expect(usePlayControls).toHaveBeenCalledTimes(1);
      expect(usePlayControls).toHaveBeenCalledWith(mockSongs, "home");
    });

    it("フル再生コールバック実行で togglePlayPause が呼ばれ、画面が閉じる", async () => {
      useOnRepeatStore.getState().open(mockSongs, 0);

      const { getByTestId } = render(<OnRepeatPlayer />);
      fireEvent.press(getByTestId("play-full-1"));

      await waitFor(() => {
        expect(mockTogglePlayPause).toHaveBeenCalledWith(
          mockSongs[0],
          undefined,
          "home",
        );
        expect(useOnRepeatStore.getState().isVisible).toBe(false);
      });
    });
  });
});
