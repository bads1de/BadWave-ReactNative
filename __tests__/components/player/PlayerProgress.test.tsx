import React from "react";
import { render, fireEvent, act } from "@testing-library/react-native";
import { AppState, AppStateStatus } from "react-native";
import PlayerProgress from "@/components/player/PlayerProgress";
import TrackPlayer, { useIsPlaying } from "@rntp/player";

// Mock dependencies
jest.mock("@rntp/player", () => ({
  __esModule: true,
  default: {
    getProgress: jest.fn(),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  useIsPlaying: jest.fn(() => false),
  Event: {
    IsPlayingChanged: "event.is-playing-changed",
    PlaybackStateChanged: "event.playback-state-changed",
    MediaItemTransition: "event.media-item-transition",
  },
}));

jest.mock("@/hooks/stores/useThemeStore", () => ({
  useThemeStore: jest.fn((selector) => {
    const mockColors = {
      primary: "#FF0000",
      subText: "#888888",
    };
    if (typeof selector === "function") {
      return selector({ colors: mockColors });
    }
    return { colors: mockColors };
  }),
}));

// mockSlider
jest.mock("@react-native-community/slider", () => {
  const React = require("react");
  const { View } = require("react-native");
  return (props: any) => React.createElement(View, props);
});

describe("PlayerProgress", () => {
  let appStateListeners: Array<(state: AppStateStatus) => void> = [];
  let addEventListenerSpy: jest.SpyInstance;
  const initialAppState = AppState.currentState;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    appStateListeners = [];
    (useIsPlaying as jest.Mock).mockReturnValue(false);
    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 0,
      duration: 100,
      buffered: 0,
    });

    addEventListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_, callback) => {
        appStateListeners.push(callback);
        return {
          remove: jest.fn(() => {
            const idx = appStateListeners.indexOf(callback);
            if (idx !== -1) appStateListeners.splice(idx, 1);
          }),
        } as any;
      });
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
      configurable: true,
    });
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

  it("renders correctly with current position and duration", () => {
    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 60,
      duration: 180,
      buffered: 0,
    });

    const { getByText, getByTestId } = render(
      <PlayerProgress onSeek={jest.fn()} isPlaying={false} />,
    );

    expect(getByText(/1:00|01:00/)).toBeTruthy();
    expect(getByText(/3:00|03:00/)).toBeTruthy();

    const slider = getByTestId("seek-slider");
    expect(slider.props.value).toBe(60000);
    expect(slider.props.maximumValue).toBe(180000);
  });

  it("calls onSeek and optimistically updates slider and time while paused", () => {
    (TrackPlayer.getProgress as jest.Mock).mockReturnValue({
      position: 10,
      duration: 180,
      buffered: 0,
    });

    const onSeek = jest.fn();
    const { getByTestId, getByText } = render(
      <PlayerProgress onSeek={onSeek} isPlaying={false} />,
    );

    const slider = getByTestId("seek-slider");
    fireEvent(slider, "onSlidingComplete", 75000);

    expect(onSeek).toHaveBeenCalledWith(75000);
    expect(getByTestId("seek-slider").props.value).toBe(75000);
    expect(getByText(/1:15|01:15/)).toBeTruthy();
  });

  it("does not poll when paused", () => {
    render(<PlayerProgress onSeek={jest.fn()} isPlaying={false} />);
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);
  });

  it("polls every 200ms while playing and active, stops in background, and syncs on resume", () => {
    render(<PlayerProgress onSeek={jest.fn()} isPlaying={true} />);
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(TrackPlayer.getProgress).toHaveBeenCalledTimes(3);

    (TrackPlayer.getProgress as jest.Mock).mockClear();
    act(() => {
      appStateListeners.forEach((cb) => cb("background"));
    });
    act(() => {
      jest.advanceTimersByTime(5000);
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

  it("does not poll when isActive is false", () => {
    render(
      <PlayerProgress onSeek={jest.fn()} isPlaying={true} isActive={false} />,
    );
    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(TrackPlayer.getProgress).not.toHaveBeenCalled();
  });
});
