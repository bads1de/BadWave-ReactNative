import { renderHook, act } from "@testing-library/react-native";
import { AppState, AppStateStatus } from "react-native";
import {
  useAppState,
  subscribeAppStateChange,
} from "@/hooks/common/useAppState";

describe("useAppState / subscribeAppStateChange", () => {
  let listeners: Array<(state: AppStateStatus) => void>;
  let removeMocks: jest.Mock[];
  let addEventListenerSpy: jest.SpyInstance;
  const initialAppState = AppState.currentState;

  beforeEach(() => {
    listeners = [];
    removeMocks = [];
    Object.defineProperty(AppState, "currentState", {
      value: "active",
      writable: true,
      configurable: true,
    });
    addEventListenerSpy = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, callback) => {
        listeners.push(callback);
        const remove = jest.fn(() => {
          const idx = listeners.indexOf(callback);
          if (idx !== -1) listeners.splice(idx, 1);
        });
        removeMocks.push(remove);
        return { remove } as any;
      });
  });

  afterEach(() => {
    addEventListenerSpy.mockRestore();
    Object.defineProperty(AppState, "currentState", {
      value: initialAppState,
      writable: true,
      configurable: true,
    });
  });

  it("複数の購読者が同時にマウントされても AppState.addEventListener は 1 回しか登録されない", () => {
    const h1 = renderHook(() => useAppState());
    const h2 = renderHook(() => useAppState());
    const changeCb = jest.fn();
    const unsub = subscribeAppStateChange(changeCb);

    expect(addEventListenerSpy).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).toHaveBeenCalledWith(
      "change",
      expect.any(Function),
    );
    expect(h1.result.current).toBe("active");
    expect(h2.result.current).toBe("active");

    unsub();
    h1.unmount();
    h2.unmount();
  });

  it("active → background → active 遷移で全購読フックとコールバックへ通知される", () => {
    const h1 = renderHook(() => useAppState());
    const h2 = renderHook(() => useAppState());
    const changeCb = jest.fn();
    const unsub = subscribeAppStateChange(changeCb);

    act(() => {
      listeners.forEach((cb) => cb("background"));
    });

    expect(h1.result.current).toBe("background");
    expect(h2.result.current).toBe("background");
    expect(changeCb).toHaveBeenCalledWith("background");

    act(() => {
      listeners.forEach((cb) => cb("active"));
    });

    expect(h1.result.current).toBe("active");
    expect(h2.result.current).toBe("active");
    expect(changeCb).toHaveBeenLastCalledWith("active");

    unsub();
    h1.unmount();
    h2.unmount();
  });

  it("全購読解除時に subscription.remove() が呼ばれ、再マウント時に最新 currentState を読み直して再登録される", () => {
    const h1 = renderHook(() => useAppState());
    const h2 = renderHook(() => useAppState());
    const changeCb = jest.fn();
    const unsub = subscribeAppStateChange(changeCb);

    h1.unmount();
    expect(removeMocks[0]).not.toHaveBeenCalled();

    h2.unmount();
    expect(removeMocks[0]).not.toHaveBeenCalled();

    unsub();
    expect(removeMocks[0]).toHaveBeenCalledTimes(1);

    Object.defineProperty(AppState, "currentState", {
      value: "background",
      writable: true,
      configurable: true,
    });

    const h3 = renderHook(() => useAppState());
    expect(addEventListenerSpy).toHaveBeenCalledTimes(2);
    expect(h3.result.current).toBe("background");

    h3.unmount();
    expect(removeMocks[1]).toHaveBeenCalledTimes(1);
  });
});
