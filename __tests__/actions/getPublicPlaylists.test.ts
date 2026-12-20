import getPublicPlaylists from "@/actions/playlist/getPublicPlaylists";
import { SUPABASE_PLAYLIST_COLUMNS } from "@/lib/db/songColumns";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));

const { mockFrom, mockSelect, mockEq, mockOrder, mockLimit } = mockFunctions;

beforeEach(() => {
  jest.clearAllMocks();
  mockLimit.mockResolvedValue({ data: [], error: null });
  mockOrder.mockReturnValue({ limit: mockLimit });
  mockEq.mockReturnValue({ order: mockOrder });
  mockSelect.mockReturnValue({ eq: mockEq });
  mockFrom.mockReturnValue({ select: mockSelect });
});

describe("getPublicPlaylists", () => {
  it("明示カラム投影（user_name 含む）・デフォルト limit=20 で公開プレイリストを取得できる", async () => {
    const playlists = [{ id: "p1", user_name: "Alice" }];
    mockLimit.mockResolvedValueOnce({ data: playlists, error: null });

    const result = await getPublicPlaylists();

    expect(result).toEqual(playlists);
    expect(mockFrom).toHaveBeenCalledWith("playlists");
    expect(mockSelect).toHaveBeenCalledWith(SUPABASE_PLAYLIST_COLUMNS);
    expect(SUPABASE_PLAYLIST_COLUMNS).toContain("user_name");
    expect(mockEq).toHaveBeenCalledWith("is_public", true);
    expect(mockOrder).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(mockLimit).toHaveBeenCalledWith(20);
  });

  it("指定した limit が反映される", async () => {
    await getPublicPlaylists(5);
    expect(mockLimit).toHaveBeenCalledWith(5);
  });

  it("エラーが発生した場合は reject する", async () => {
    mockLimit.mockResolvedValueOnce({
      data: null,
      error: { message: "error" },
    });

    await expect(getPublicPlaylists(5)).rejects.toThrow("error");
  });
});
