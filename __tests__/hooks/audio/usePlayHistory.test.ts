import { renderHook, act } from "@testing-library/react-native";
import usePlayHistory from "@/hooks/audio/usePlayHistory";
import recordPlayAction from "@/actions/user/recordPlay";
import { useUser } from "@/hooks/data/useUser";
import { useNetworkStatus } from "@/hooks/common/useNetworkStatus";

jest.mock("@/actions/user/recordPlay", () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock("@/hooks/data/useUser", () => ({
  useUser: jest.fn(),
}));

jest.mock("@/hooks/common/useNetworkStatus", () => ({
  useNetworkStatus: jest.fn(),
}));

describe("usePlayHistory", () => {
  const mockedRecordPlayAction = recordPlayAction as jest.Mock;
  const mockedUseUser = useUser as jest.Mock;
  const mockedUseNetworkStatus = useNetworkStatus as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedRecordPlayAction.mockResolvedValue(undefined);
    mockedUseUser.mockReturnValue({ data: { id: "user-1" } });
    mockedUseNetworkStatus.mockReturnValue({ isOnline: true });
  });

  it("オンラインかつログイン済みの場合に再生履歴を記録する", async () => {
    const { result } = renderHook(() => usePlayHistory());

    await act(async () => {
      await result.current.recordPlay("song-1");
    });

    expect(mockedRecordPlayAction).toHaveBeenCalledTimes(1);
    expect(mockedRecordPlayAction).toHaveBeenCalledWith("song-1", "user-1");
  });

  it("空の songId の場合は記録をスキップする", async () => {
    const { result } = renderHook(() => usePlayHistory());

    await act(async () => {
      await result.current.recordPlay("");
    });

    expect(mockedRecordPlayAction).not.toHaveBeenCalled();
  });

  it("オフライン時は記録をスキップする", async () => {
    mockedUseNetworkStatus.mockReturnValue({ isOnline: false });
    const { result } = renderHook(() => usePlayHistory());

    await act(async () => {
      await result.current.recordPlay("song-1");
    });

    expect(mockedRecordPlayAction).not.toHaveBeenCalled();
  });

  it("未ログイン（user が null/undefined）時は記録をスキップする", async () => {
    mockedUseUser.mockReturnValue({ data: null });
    const { result } = renderHook(() => usePlayHistory());

    await act(async () => {
      await result.current.recordPlay("song-1");
    });

    expect(mockedRecordPlayAction).not.toHaveBeenCalled();
  });

  it("user オブジェクト参照が変わっても user.id と isOnline が同じなら recordPlay の参照を維持する", () => {
    mockedUseUser.mockReturnValue({
      data: { id: "user-1", full_name: "Alice" },
    });
    const { result, rerender } = renderHook(() => usePlayHistory());
    const initialRecordPlay = result.current.recordPlay;
    const initialReturnValue = result.current;

    mockedUseUser.mockReturnValue({
      data: { id: "user-1", full_name: "Alice Updated" },
    });
    rerender({});

    expect(result.current.recordPlay).toBe(initialRecordPlay);
    expect(result.current).toBe(initialReturnValue);
  });

  it("user.id が変わった場合は新しい userId で記録する", async () => {
    mockedUseUser.mockReturnValue({ data: { id: "user-1" } });
    const { result, rerender } = renderHook(() => usePlayHistory());

    mockedUseUser.mockReturnValue({ data: { id: "user-2" } });
    rerender({});

    await act(async () => {
      await result.current.recordPlay("song-2");
    });

    expect(mockedRecordPlayAction).toHaveBeenCalledWith("song-2", "user-2");
  });
});


