import React from "react";
import { renderHook, act, waitFor } from "@testing-library/react-native";
import { useActiveTrackSync } from "@/hooks/audio/useActiveTrackSync";

jest.mock("@rntp/player", () => ({
  useActiveMediaItem: jest.fn(),
}));

jest.mock("@/hooks/audio/useOnPlay", () => ({
  __esModule: true,
  default: jest.fn(),
}));

const mockSetCurrentSong = jest.fn();
jest.mock("@/hooks/stores/useAudioStore", () => ({
  useAudioStore: jest.fn((selector: (s: any) => any) =>
    selector({ setCurrentSong: mockSetCurrentSong }),
  ),
}));

const mockSetQueueState = jest.fn();
jest.mock("@/hooks/audio/TrackPlayer/useQueueStore", () => ({
  useQueueStore: jest.fn((selector: (s: any) => any) =>
    selector({ setQueueState: mockSetQueueState }),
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

  beforeEach(() => {
    jest.clearAllMocks();
    TrackPlayer.useActiveMediaItem.mockReturnValue(null);
  });

  it("StrictMode 環境でもトラック変更時に currentSong / queueState / onPlay を同期する", async () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    let activeTrack: any = null;
    TrackPlayer.useActiveMediaItem.mockImplementation(() => activeTrack);

    const { rerender } = renderHook(
      ({ songMap }: { songMap?: Record<string, any> }) =>
        useActiveTrackSync(songMap),
      {
        initialProps: { songMap: { "song-1": song1 } },
        wrapper: ({ children }: { children: React.ReactNode }) =>
          React.createElement(React.StrictMode, null, children),
      },
    );

    await act(async () => {
      activeTrack = { mediaId: "song-1", extras: { originalSong: song1 } };
      rerender({ songMap: { "song-1": song1 } });
    });

    await waitFor(() => {
      expect(mockSetCurrentSong).toHaveBeenCalledWith(song1);
      expect(mockSetQueueState).toHaveBeenCalled();
      expect(mockOnPlay).toHaveBeenCalledWith("song-1");
    });
  });

  it("初期マウント時に既に存在する activeTrack では onPlay を呼ばない", () => {
    const mockOnPlay = jest.fn().mockResolvedValue(true);
    useOnPlay.mockReturnValue(mockOnPlay);

    TrackPlayer.useActiveMediaItem.mockReturnValue({
      mediaId: "song-1",
      extras: { originalSong: song1 },
    });

    renderHook(() => useActiveTrackSync());

    expect(mockSetCurrentSong).toHaveBeenCalledWith(song1);
    expect(mockOnPlay).not.toHaveBeenCalled();
  });
});
