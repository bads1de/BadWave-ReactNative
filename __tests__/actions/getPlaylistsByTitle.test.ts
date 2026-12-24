import getPlaylistsByTitle from "@/actions/playlist/getPlaylistsByTitle";
import {
  SUPABASE_LIST_LIMIT,
  SUPABASE_PLAYLIST_COLUMNS,
} from "@/lib/db/songColumns";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));

const { mockFrom, mockSelect, mockEq, mockIlike, mockOrder, mockLimit } =
  mockFunctions;

beforeEach(() => {
  jest.clearAllMocks();
  mockLimit.mockResolvedValue({ data: [], error: null });
  mockOrder.mockReturnValue({ limit: mockLimit });
  mockIlike.mockReturnValue({ order: mockOrder });
  mockEq.mockReturnValue({ ilike: mockIlike });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockFrom.mockReturnValue({ select: mockSelect });
});

describe("getPlaylistsByTitle", () => {
  it("明示カラム投影・is_public=true・LIMIT 付きでプレイリストを検索できる", async () => {
    const playlists = [{ id: "p1" }, { id: "p2" }];
    mockLimit.mockResolvedValueOnce({ data: playlists, error: null });

    const result = await getPlaylistsByTitle("test");

    expect(result).toEqual(playlists);
    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockSelect).toHaveBeenCalledWith(SUPABASE_PLAYLIST_COLUMNS);
    expect(mockEq).toHaveBeenCalledWith("is_public", true);
    expect(mockIlike).toHaveBeenCalledWith("title", "%test%");
    expect(mockOrder).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(mockLimit).toHaveBeenCalledWith(SUPABASE_LIST_LIMIT);
  });

  it("検索語に含まれる LIKE ワイルドカード (%, _) とバックスラッシュをエスケープする", async () => {
    mockLimit.mockResolvedValueOnce({ data: [], error: null });

    await getPlaylistsByTitle("50%_off\\test");

    expect(mockIlike).toHaveBeenCalledWith("title", "%50\\%\\_off\\\\test%");
  });

  it("エラーが発生した場合は reject する", async () => {
    mockLimit.mockResolvedValueOnce({
      data: null,
      error: { message: "error" },
    });

    await expect(getPlaylistsByTitle("test")).rejects.toThrow("error");
  });
});
