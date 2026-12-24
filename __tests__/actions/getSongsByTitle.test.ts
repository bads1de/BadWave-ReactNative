import getSongsByTitle from "@/actions/song/getSongsByTitle";
import {
  SUPABASE_LIST_LIMIT,
  SUPABASE_SONG_LIST_COLUMNS,
} from "@/lib/db/songColumns";
import { mockFunctions } from "@/__mocks__/supabase";

jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));

const { mockFrom, mockSelect, mockIlike, mockOrder, mockLimit } = mockFunctions;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("getSongsByTitle", () => {
  it("lyrics を含まない投影と LIMIT 付きでタイトル検索できる", async () => {
    const songs = [{ id: "s1" }, { id: "s2" }];
    mockLimit.mockResolvedValueOnce({ data: songs, error: null });
    mockOrder.mockReturnValue({ limit: mockLimit });
    mockIlike.mockReturnValue({ order: mockOrder });
    mockSelect.mockReturnValue({ ilike: mockIlike });
    mockFrom.mockReturnValue({ select: mockSelect });

    const result = await getSongsByTitle("test");

    expect(result).toEqual(songs);
    expect(mockFrom).toHaveBeenCalledWith("songs");
    expect(mockSelect).toHaveBeenCalledWith(SUPABASE_SONG_LIST_COLUMNS);
    expect(SUPABASE_SONG_LIST_COLUMNS).not.toContain("lyrics");
    expect(mockIlike).toHaveBeenCalledWith("title", "%test%");
    expect(mockOrder).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(mockLimit).toHaveBeenCalledWith(SUPABASE_LIST_LIMIT);
  });

  it("検索語に含まれる LIKE ワイルドカード (%, _) とバックスラッシュをエスケープする", async () => {
    mockLimit.mockResolvedValueOnce({ data: [], error: null });
    mockOrder.mockReturnValue({ limit: mockLimit });
    mockIlike.mockReturnValue({ order: mockOrder });
    mockSelect.mockReturnValue({ ilike: mockIlike });
    mockFrom.mockReturnValue({ select: mockSelect });

    await getSongsByTitle("50%_off\\test");

    expect(mockIlike).toHaveBeenCalledWith("title", "%50\\%\\_off\\\\test%");
  });

  it("エラーが発生した場合", async () => {
    mockLimit.mockResolvedValueOnce({
      data: null,
      error: { message: "error" },
    });
    mockOrder.mockReturnValue({ limit: mockLimit });
    mockIlike.mockReturnValue({ order: mockOrder });
    mockSelect.mockReturnValue({ ilike: mockIlike });
    mockFrom.mockReturnValue({ select: mockSelect });

    await expect(getSongsByTitle("test")).rejects.toThrow("error");
  });
});
