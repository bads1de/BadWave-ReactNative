import signOut from "@/actions/auth/signOut";
import { mockFunctions } from "@/__mocks__/supabase";
import { clearUserLocalData } from "@/actions/auth/clearUserLocalData";

// supabaseのモックを設定
jest.mock("@/lib/supabase", () => require("@/__mocks__/supabase"));
jest.mock("@/actions/auth/clearUserLocalData", () => ({
  clearUserLocalData: jest.fn().mockResolvedValue(undefined),
}));

const { mockSignOut } = mockFunctions;

describe("signOut", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (clearUserLocalData as jest.Mock).mockResolvedValue(undefined);
  });

  it("サインアウトできる", async () => {
    mockSignOut.mockResolvedValueOnce({ error: null });

    await expect(signOut()).resolves.toBeUndefined();

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
  });

  it("ローカルデータ削除に失敗してもサインアウト自体は成功する", async () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    mockSignOut.mockResolvedValueOnce({ error: null });
    (clearUserLocalData as jest.Mock).mockRejectedValueOnce(new Error("DB error"));

    await expect(signOut()).resolves.toBeUndefined();

    expect(clearUserLocalData).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it("エラー時にエラーをスローする", async () => {
    mockSignOut.mockResolvedValueOnce({
      error: new Error("Sign out failed"),
    });

    await expect(signOut()).rejects.toThrow("Sign out failed");
    expect(clearUserLocalData).not.toHaveBeenCalled();
  });
});
