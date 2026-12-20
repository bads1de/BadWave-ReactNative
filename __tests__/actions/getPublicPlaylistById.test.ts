import getPublicPlaylistById from "@/actions/playlist/getPublicPlaylistById";
import {
  SUPABASE_PLAYLIST_COLUMNS,
  SUPABASE_SONG_LIST_COLUMNS,
} from "@/lib/db/songColumns";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/lib/utils/retry", () => ({
  withSupabaseRetry: jest.fn(async (fn: () => Promise<unknown>) => {
    const result = await fn();
    if (
      result !== null &&
      typeof result === "object" &&
      "error" in result &&
      (result as { error: unknown }).error
    ) {
      const err = (result as { error: { message?: string } }).error;
      throw new Error(err?.message ?? String(err));
    }
    return result;
  }),
}));

const { mockFrom, mockSelect, mockEq, mockOrder, mockMaybeSingle } =
  mockFunctions;

describe("getPublicPlaylistById", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("playlists と playlist_songs を並列発行し、lyrics を含まない投影で取得する", async () => {
    let resolvePlaylist!: (val: unknown) => void;
    let resolveSongs!: (val: unknown) => void;
    const playlistPromise = new Promise((res) => {
      resolvePlaylist = res;
    });
    const songsPromise = new Promise((res) => {
      resolveSongs = res;
    });

    const playlistEqChain: any = {
      eq: jest.fn(() => playlistEqChain),
      maybeSingle: mockMaybeSingle.mockReturnValueOnce(playlistPromise),
    };
    const songsEqChain: any = {
      eq: jest.fn(() => songsEqChain),
      order: mockOrder.mockReturnValueOnce(songsPromise),
    };

    mockFrom.mockImplementation((table: string) => {
      if (table === "playlists") {
        return {
          select: jest.fn((cols: string) => {
            mockSelect(table, cols);
            return playlistEqChain;
          }),
        };
      }
      return {
        select: jest.fn((cols: string) => {
          mockSelect(table, cols);
          return songsEqChain;
        }),
      };
    });

    const pending = getPublicPlaylistById("pub-1");

    // 1つ目の Promise が未解決の時点で、2つ目のクエリも既に開始されていること
    await Promise.resolve();
    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockFrom).toHaveBeenCalledWith("playlist_songs");
    expect(mockSelect).toHaveBeenCalledWith(
      "playlists",
      SUPABASE_PLAYLIST_COLUMNS,
    );
    expect(mockSelect).toHaveBeenCalledWith(
      "playlist_songs",
      `songs(${SUPABASE_SONG_LIST_COLUMNS})`,
    );
    expect(`songs(${SUPABASE_SONG_LIST_COLUMNS})`).not.toContain("lyrics");

    resolvePlaylist({
      data: {
        id: "pub-1",
        user_id: "u2",
        title: "Public Mix",
        is_public: true,
        created_at: "2026-01-01",
      },
      error: null,
    });
    resolveSongs({
      data: [
        { songs: { id: "s1", title: "Track 1" } },
        { songs: null },
        { songs: { id: "s2", title: "Track 2" } },
      ],
      error: null,
    });

    const result = await pending;
    expect(result).toEqual({
      playlist: {
        id: "pub-1",
        user_id: "u2",
        title: "Public Mix",
        is_public: true,
        created_at: "2026-01-01",
      },
      songs: [
        { id: "s1", title: "Track 1" },
        { id: "s2", title: "Track 2" },
      ],
    });
  });

  it("playlist が null（非公開/存在しない）の場合は songs が返っても null を返す", async () => {
    const playlistEqChain: any = {
      eq: jest.fn(() => playlistEqChain),
      maybeSingle: mockMaybeSingle.mockResolvedValueOnce({
        data: null,
        error: null,
      }),
    };
    const songsEqChain: any = {
      eq: jest.fn(() => songsEqChain),
      order: mockOrder.mockResolvedValueOnce({
        data: [{ songs: { id: "s1" } }],
        error: null,
      }),
    };

    mockFrom.mockImplementation((table: string) => ({
      select: jest.fn(() =>
        table === "playlists" ? playlistEqChain : songsEqChain,
      ),
    }));

    await expect(getPublicPlaylistById("missing")).resolves.toBeNull();
  });

  it("クエリエラー時は例外を投げる", async () => {
    const playlistEqChain: any = {
      eq: jest.fn(() => playlistEqChain),
      maybeSingle: mockMaybeSingle.mockResolvedValueOnce({
        data: null,
        error: { message: "Playlist fetch failed" },
      }),
    };
    const songsEqChain: any = {
      eq: jest.fn(() => songsEqChain),
      order: mockOrder.mockResolvedValueOnce({ data: [], error: null }),
    };

    mockFrom.mockImplementation((table: string) => ({
      select: jest.fn(() =>
        table === "playlists" ? playlistEqChain : songsEqChain,
      ),
    }));

    await expect(getPublicPlaylistById("err-1")).rejects.toThrow(
      "Playlist fetch failed",
    );
  });
});
