import { renderHook, act, waitFor } from "@testing-library/react-native";
import NetInfo from "@react-native-community/netinfo";
import { onlineManager } from "@tanstack/react-query";
import { useNetworkStore } from "@/hooks/stores/useNetworkStore";

jest.mock("@react-native-community/netinfo", () => ({
  fetch: jest.fn().mockResolvedValue({ isConnected: true }),
  addEventListener: jest.fn(() => jest.fn()),
}));

jest.mock("@tanstack/react-query", () => ({
  onlineManager: {
    setOnline: jest.fn(),
  },
}));

describe("useNetworkStore", () => {
  beforeEach(() => {
    useNetworkStore.setState({
      isOnline: true,
      _initialized: false,
    });
  });

  it("should have default isOnline as true", () => {
    const { result } = renderHook(() => useNetworkStore());
    expect(result.current.isOnline).toBe(true);
  });

  it("should set isOnline", () => {
    const { result } = renderHook(() => useNetworkStore());

    act(() => {
      useNetworkStore.setState({ isOnline: false });
    });

    expect(result.current.isOnline).toBe(false);
  });

  it("should initialize only once", () => {
    const { result } = renderHook(() => useNetworkStore());

    act(() => {
      result.current._init();
    });

    expect(result.current._initialized).toBe(true);
  });

  it("should not re-initialize if already initialized", () => {
    useNetworkStore.setState({ _initialized: true });

    const { result } = renderHook(() => useNetworkStore());
    const unsubscribe = result.current._init();

    expect(typeof unsubscribe).toBe("function");
  });

  it("should reset _initialized when cleanup function is called", () => {
    const mockUnsubscribe = jest.fn();
    (NetInfo.addEventListener as jest.Mock).mockReturnValueOnce(mockUnsubscribe);

    const { result } = renderHook(() => useNetworkStore());
    let cleanup: () => void = () => {};
    act(() => {
      cleanup = result.current._init();
    });

    expect(result.current._initialized).toBe(true);

    act(() => {
      cleanup();
    });

    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(result.current._initialized).toBe(false);
  });

  it("should sync onlineManager.setOnline with NetInfo state", async () => {
    let listener: ((state: { isConnected: boolean | null }) => void) | undefined;
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({ isConnected: false });
    (NetInfo.addEventListener as jest.Mock).mockImplementationOnce((cb) => {
      listener = cb;
      return jest.fn();
    });

    const { result } = renderHook(() => useNetworkStore());
    act(() => {
      result.current._init();
    });

    await waitFor(() => {
      expect(onlineManager.setOnline).toHaveBeenCalledWith(false);
    });

    act(() => {
      listener?.({ isConnected: true });
    });

    expect(onlineManager.setOnline).toHaveBeenCalledWith(true);
  });
});
