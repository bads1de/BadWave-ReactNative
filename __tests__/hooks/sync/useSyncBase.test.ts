import { renderHook } from "@testing-library/react-native";
import { useSyncBase } from "@/hooks/sync/useSyncBase";

import { useQuery } from "@tanstack/react-query";

const mockInvalidateQueries = jest.fn();
const mockRefetch = jest.fn();

jest.mock("@tanstack/react-query", () => ({
  useQuery: jest.fn(),
  useQueryClient: jest.fn(() => ({
    invalidateQueries: mockInvalidateQueries,
  })),
}));

describe("useSyncBase", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should return syncedCount as 0 when no data", () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });

    const { result } = renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "songs"],
        queryFn: jest.fn(),
        invalidateQueryKey: ["songs"],
      })
    );

    expect(result.current.syncedCount).toBe(0);
  });

  it("should return isSyncing from isFetching", () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: true,
      error: null,
      refetch: mockRefetch,
    });

    const { result } = renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "songs"],
        queryFn: jest.fn(),
        invalidateQueryKey: ["songs"],
      })
    );

    expect(result.current.isSyncing).toBe(true);
  });

  it("should return syncError from error", () => {
    const mockError = new Error("Sync failed");
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: mockError,
      refetch: mockRefetch,
    });

    const { result } = renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "songs"],
        queryFn: jest.fn(),
        invalidateQueryKey: ["songs"],
      })
    );

    expect(result.current.syncError).toBe(mockError);
  });

  it("should call triggerSync which maps to refetch", () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });

    const { result } = renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "songs"],
        queryFn: jest.fn(),
        invalidateQueryKey: ["songs"],
      })
    );

    result.current.triggerSync();
    expect(mockRefetch).toHaveBeenCalled();
  });

  it("should pass enabled option to useQuery", () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });

    renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "songs"],
        queryFn: jest.fn(),
        invalidateQueryKey: ["songs"],
        enabled: true,
      })
    );

    expect(useQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
      })
    );
  });

  it("queryFn ラッパーは skipped でなければ synced: 0 でもキャッシュを無効化する", async () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });

    renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "playlists"],
        queryFn: async () => ({ synced: 0 }),
        invalidateQueryKeys: [["playlists", "u1"], ["playlistById"]],
      })
    );

    const passedOptions = (useQuery as jest.Mock).mock.calls[0][0];
    await passedOptions.queryFn();

    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["playlists", "u1"],
    });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({
      queryKey: ["playlistById"],
    });
  });

  it("queryFn ラッパーは skipped: true のときキャッシュを無効化しない", async () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });

    renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "playlists"],
        queryFn: async () => ({ synced: 0, skipped: true }),
        invalidateQueryKey: ["playlists"],
      })
    );

    const passedOptions = (useQuery as jest.Mock).mock.calls[0][0];
    await passedOptions.queryFn();

    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });

  it("queryFn ラッパーは abort 後にキャッシュを無効化せず AbortError を伝播する", async () => {
    (useQuery as jest.Mock).mockReturnValue({
      data: undefined,
      isFetching: false,
      error: null,
      refetch: mockRefetch,
    });
    const controller = new AbortController();

    renderHook(() =>
      useSyncBase({
        queryKey: ["sync", "playlists"],
        queryFn: async (signal) => {
          controller.abort();
          return { synced: 0, skipped: Boolean(signal?.aborted) };
        },
        invalidateQueryKey: ["playlists"],
      })
    );

    const passedOptions = (useQuery as jest.Mock).mock.calls[0][0];
    await expect(
      passedOptions.queryFn({ signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });
});
