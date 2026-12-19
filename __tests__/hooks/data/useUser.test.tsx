import React from "react";
import { renderHook, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useUser } from "@/hooks/data/useUser";
import { getUser } from "@/actions/user/getUser";
import { useAuth } from "@/providers/AuthProvider";

jest.mock("@/actions/user/getUser", () => ({
  getUser: jest.fn(),
}));

jest.mock("@/providers/AuthProvider", () => ({
  useAuth: jest.fn(),
}));

const mockGetUser = getUser as jest.Mock;
const mockUseAuth = useAuth as jest.Mock;

describe("useUser", () => {
  let queryClient: QueryClient;

  const createWrapper = () => {
    return ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });
  });

  it("未ログイン時は getUser を呼び出さない", async () => {
    mockUseAuth.mockReturnValue({
      session: null,
      setSession: jest.fn(),
    });

    const { result } = renderHook(() => useUser(), {
      wrapper: createWrapper(),
    });

    // 非同期マイクロタスク消化後も実行されないこと
    await waitFor(() => {
      expect(result.current.fetchStatus).toBe("idle");
    });

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
    expect(result.current.error).toBeNull();
  });

  it("ログイン時は session.user.id を getUser に渡してユーザー情報を取得する", async () => {
    const mockUser = { id: "user-1", full_name: "Alice" };
    mockUseAuth.mockReturnValue({
      session: { user: { id: "user-1" }, access_token: "token-1" },
      setSession: jest.fn(),
    });
    mockGetUser.mockResolvedValueOnce(mockUser);

    const { result } = renderHook(() => useUser(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(mockUser);
    });

    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(mockGetUser).toHaveBeenCalledWith("user-1");
  });

  it("未ログインからログイン状態へ遷移すると getUser を実行する", async () => {
    const mockUser = { id: "user-2", full_name: "Bob" };
    mockUseAuth.mockReturnValue({
      session: null,
      setSession: jest.fn(),
    });
    mockGetUser.mockResolvedValueOnce(mockUser);

    const { result, rerender } = renderHook(() => useUser(), {
      wrapper: createWrapper(),
    });

    expect(mockGetUser).not.toHaveBeenCalled();

    mockUseAuth.mockReturnValue({
      session: { user: { id: "user-2" }, access_token: "token-2" },
      setSession: jest.fn(),
    });

    rerender({});

    await waitFor(() => {
      expect(result.current.data).toEqual(mockUser);
    });

    expect(mockGetUser).toHaveBeenCalledTimes(1);
    expect(mockGetUser).toHaveBeenCalledWith("user-2");
  });
});
