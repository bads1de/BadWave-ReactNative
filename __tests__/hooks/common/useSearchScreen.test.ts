import { renderHook, act } from "@testing-library/react-native";
import { useSearchScreen } from "@/hooks/common/useSearchScreen";

jest.mock("expo-router", () => ({
  useRouter: jest.fn(() => ({
    push: jest.fn(),
  })),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: jest.fn(() => ({
    data: [],
    isLoading: false,
    error: null,
  })),
}));

jest.mock("@/actions/song/getSongsByTitle", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("@/actions/playlist/getPlaylistsByTitle", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("@/hooks/audio/useAudioPlayer", () => ({
  usePlayControls: jest.fn(() => ({
    togglePlayPause: jest.fn(),
  })),
}));

const mockSearchHistoryState = {
  history: [] as string[],
  addQuery: jest.fn(),
  removeQuery: jest.fn(),
  clearHistory: jest.fn(),
  loadHistory: jest.fn(),
};

jest.mock("@/hooks/stores/useSearchHistoryStore", () => ({
  useSearchHistoryStore: jest.fn((selector) =>
    selector(mockSearchHistoryState),
  ),
}));

jest.mock("@/hooks/common/useStableCallback", () => ({
  useStableCallback: (fn: any) => fn,
}));

describe("useSearchScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchHistoryState.history = [];
  });

  it("should have default state without unused rawQuery/setRawQuery", () => {
    const { result } = renderHook(() => useSearchScreen());

    expect("rawQuery" in result.current).toBe(false);
    expect("setRawQuery" in result.current).toBe(false);
    expect(result.current.debouncedQuery).toBe("");
    expect(result.current.searchType).toBe("songs");
    expect(result.current.songs).toEqual([]);
    expect(result.current.playlists).toEqual([]);
  });

  it("should update debouncedQuery", () => {
    const { result } = renderHook(() => useSearchScreen());

    act(() => {
      result.current.setDebouncedQuery("debounced");
    });

    expect(result.current.debouncedQuery).toBe("debounced");
  });

  it("should update searchType", () => {
    const { result } = renderHook(() => useSearchScreen());

    act(() => {
      result.current.setSearchType("playlists");
    });

    expect(result.current.searchType).toBe("playlists");
  });

  it("should compute showHistory correctly based on debouncedQuery and history", () => {
    mockSearchHistoryState.history = [];
    const { result, rerender } = renderHook(() => useSearchScreen());

    // debouncedQuery is empty, history is empty
    expect(result.current.showHistory).toBe(false);

    // debouncedQuery is empty, history exists -> showHistory = true
    mockSearchHistoryState.history = ["retro"];
    rerender({});
    expect(result.current.showHistory).toBe(true);

    // debouncedQuery is non-empty -> showHistory = false
    act(() => {
      result.current.setDebouncedQuery("city pop");
    });
    expect(result.current.showHistory).toBe(false);
  });

  it("should update debouncedQuery and controlledValue on handleHistorySelect", () => {
    const { result } = renderHook(() => useSearchScreen());

    act(() => {
      result.current.handleHistorySelect("city pop");
    });

    expect(result.current.debouncedQuery).toBe("city pop");
    expect(result.current.controlledValue).toBe("city pop");
  });

  it("should compute showEmptyState correctly", () => {
    const { result } = renderHook(() => useSearchScreen());

    // debouncedQuery is empty
    expect(result.current.showEmptyState).toBe(false);
  });
});
