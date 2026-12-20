import { useSyncExternalStore } from "react";
import { AppState, AppStateStatus } from "react-native";

type SnapshotListener = () => void;
type AppStateChangeListener = (state: AppStateStatus) => void;

const snapshotListeners = new Set<SnapshotListener>();
const changeListeners = new Set<AppStateChangeListener>();

let currentAppState: AppStateStatus = AppState.currentState ?? "active";
let appStateSubscription: { remove: () => void } | null = null;

function handleAppStateChange(nextState: AppStateStatus): void {
  currentAppState = nextState;
  snapshotListeners.forEach((listener) => listener());
  changeListeners.forEach((listener) => listener(nextState));
}

function ensureSubscribed(): void {
  if (appStateSubscription !== null) return;
  currentAppState = AppState.currentState ?? "active";
  appStateSubscription = AppState.addEventListener(
    "change",
    handleAppStateChange,
  );
}

function cleanupIfUnused(): void {
  if (snapshotListeners.size > 0 || changeListeners.size > 0) return;
  appStateSubscription?.remove();
  appStateSubscription = null;
}

function subscribeSnapshot(listener: SnapshotListener): () => void {
  ensureSubscribed();
  snapshotListeners.add(listener);
  return () => {
    snapshotListeners.delete(listener);
    cleanupIfUnused();
  };
}

function getAppStateSnapshot(): AppStateStatus {
  if (appStateSubscription === null) {
    return AppState.currentState ?? "active";
  }
  return currentAppState;
}

/**
 * アプリの AppState 変化を単一のネイティブリスナーで購読する。
 * イベント駆動同期（useEffect 内の setState 回避）向け。
 */
export function subscribeAppStateChange(
  listener: AppStateChangeListener,
): () => void {
  ensureSubscribed();
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
    cleanupIfUnused();
  };
}

/**
 * 現在の AppStateStatus を返す。複数コンポーネントから利用しても
 * AppState.addEventListener("change", ...) は常に 1 回のみ登録される。
 */
export function useAppState(): AppStateStatus {
  return useSyncExternalStore(
    subscribeSnapshot,
    getAppStateSnapshot,
    getAppStateSnapshot,
  );
}
