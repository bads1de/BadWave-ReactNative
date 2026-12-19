import { renderHook, act } from "@testing-library/react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LAYOUT } from "@/constants";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import { usePlayerStore } from "@/hooks/stores/usePlayerStore";
import { useContentBottomPadding } from "@/hooks/common/useContentBottomPadding";
import Song from "@/types";

const songA: Song = {
  id: "song-a",
  user_id: "user-1",
  title: "Song A",
  author: "Artist A",
  song_path: "https://example.com/a.mp3",
  image_path: "https://example.com/a.jpg",
  count: "10",
  like_count: "5",
  created_at: "2024-01-01T00:00:00Z",
};

const songB: Song = {
  id: "song-b",
  user_id: "user-1",
  title: "Song B",
  author: "Artist B",
  song_path: "https://example.com/b.mp3",
  image_path: "https://example.com/b.jpg",
  count: "20",
  like_count: "8",
  created_at: "2024-01-02T00:00:00Z",
};

describe("useContentBottomPadding", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      right: 0,
      bottom: 20,
      left: 0,
    });
    useAudioStore.setState({ currentSong: null });
    usePlayerStore.setState({
      showPlayer: false,
      isMiniPlayerVisible: true,
    });
  });

  it("再生中の曲がない場合はミニプレイヤー分の高さを加算しない", () => {
    const { result } = renderHook(() => useContentBottomPadding());

    expect(result.current).toBe(
      LAYOUT.tabBarHeight + 20 + LAYOUT.contentGap,
    );
  });

  it("再生中の曲がありミニプレイヤー表示中はミニプレイヤー分の高さを加算する", () => {
    useAudioStore.setState({ currentSong: songA });

    const { result } = renderHook(() => useContentBottomPadding());

    expect(result.current).toBe(
      LAYOUT.tabBarHeight + 20 + LAYOUT.miniPlayerHeight + LAYOUT.contentGap,
    );
  });

  it("フルプレイヤー表示中はミニプレイヤー分の高さを加算しない", () => {
    useAudioStore.setState({ currentSong: songA });
    usePlayerStore.setState({ showPlayer: true, isMiniPlayerVisible: true });

    const { result } = renderHook(() => useContentBottomPadding());

    expect(result.current).toBe(
      LAYOUT.tabBarHeight + 20 + LAYOUT.contentGap,
    );
  });

  it("ミニプレイヤー非表示設定のときはミニプレイヤー分の高さを加算しない", () => {
    useAudioStore.setState({ currentSong: songA });
    usePlayerStore.setState({ showPlayer: false, isMiniPlayerVisible: false });

    const { result } = renderHook(() => useContentBottomPadding());

    expect(result.current).toBe(
      LAYOUT.tabBarHeight + 20 + LAYOUT.contentGap,
    );
  });

  it("曲 A から曲 B へ切り替わっても再レンダリングされない（boolean セレクタ購読）", () => {
    useAudioStore.setState({ currentSong: songA });
    let renderCount = 0;

    const { result } = renderHook(() => {
      renderCount += 1;
      return useContentBottomPadding();
    });

    expect(renderCount).toBe(1);
    const expectedWithMiniPlayer =
      LAYOUT.tabBarHeight + 20 + LAYOUT.miniPlayerHeight + LAYOUT.contentGap;
    expect(result.current).toBe(expectedWithMiniPlayer);

    act(() => {
      useAudioStore.setState({ currentSong: songB });
    });

    // currentSong オブジェクトが変わっても有無（true -> true）が変わらないため再レンダリングしない
    expect(renderCount).toBe(1);
    expect(result.current).toBe(expectedWithMiniPlayer);
  });

  it("null -> songA -> null の遷移ではパディングが正しく追従する", () => {
    const { result } = renderHook(() => useContentBottomPadding());
    const basePadding = LAYOUT.tabBarHeight + 20 + LAYOUT.contentGap;

    expect(result.current).toBe(basePadding);

    act(() => {
      useAudioStore.setState({ currentSong: songA });
    });
    expect(result.current).toBe(basePadding + LAYOUT.miniPlayerHeight);

    act(() => {
      useAudioStore.setState({ currentSong: null });
    });
    expect(result.current).toBe(basePadding);
  });
});
