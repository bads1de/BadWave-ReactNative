/**
 * @fileoverview 音楽プレーヤーのコアサービス
 * このモジュールは、アプリケーション全体の音楽再生機能を管理します。
 * @rntp/playerを使用して、以下の機能を提供します：
 * - プレーヤーの初期化と設定
 * - 再生制御
 * - キュー管理
 * - バックグラウンド再生
 * - メディアコントロール
 */

import TrackPlayer, { Event, PlayerCommand } from "@rntp/player";
import { setVideoCacheSizeAsync } from "expo-video";
import { Platform } from "react-native";
import { VIDEO_CACHE_MAX_SIZE_BYTES } from "@/lib/audio/videoPlayerConfig";

/** @rntp/player のディスクキャッシュ上限（150MB） */
export const AUDIO_CACHE_MAX_SIZE_BYTES = 150 * 1024 * 1024;
export const NATIVE_PLAYER_READY_EVENT = "event.player-ready";
const NATIVE_PLAYER_READY_TIMEOUT_MS = 5000;

/**
 * Android は MediaController.Builder.buildAsync() の完了が setupPlayer() の戻り値より遅れる。
 * 接続完了後にネイティブパッチが専用イベントを直接 emit するため、それを待ってからキュー操作を行う。
 * イベントを受信できない未パッチ/異常環境ではタイムアウトで false を返し、呼び出し側で警告して続行する。
 */
export function waitForNativePlayerReady(
  timeoutMs: number = NATIVE_PLAYER_READY_TIMEOUT_MS,
): Promise<boolean> {
  if (Platform.OS !== "android") {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    let subscription: { remove: () => void } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (subscription) {
        subscription.remove();
        subscription = undefined;
      }
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };

    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ready);
    };

    subscription = TrackPlayer.addEventListener(
      NATIVE_PLAYER_READY_EVENT as Event,
      () => {
        finish(true);
      },
    );
    if (!settled) {
      timer = setTimeout(() => {
        finish(false);
      }, timeoutMs);
    }
  });
}

/**
 * プレーヤーの初期設定を行う
 * @description
 * プレーヤーのセットアップと基本的な設定を行います。
 * 以下の処理を実行します：
 * 1. プレーヤーサービスの実行状態確認
 * 2. 新規セットアップ（未実行の場合）
 * 3. 基本設定の適用（自動割り込み処理、キャパビリティなど）
 *
 * @returns {Promise<boolean>} 初期設定が成功したかどうか
 * @throws {Error} セットアップに失敗した場合
 *
 * @example
 * ```typescript
 * try {
 *   const isSetup = await setupPlayer();
 *   if (isSetup) {
 *     console.log('プレーヤーの準備完了');
 *   }
 * } catch (error) {
 *   console.error('プレーヤーのセットアップに失敗:', error);
 * }
 * ```
 */
// モジュールレベルのセットアップ状態フラグ（v5 の setupPlayer は二重呼び出しで例外を投げる）
let isPlayerSetup = false;
// 進行中のセットアップ Promise（並列呼び出し・初回再生タップでの重複初期化を防止）
let setupPromise: Promise<boolean> | null = null;
// セットアップ成功時の通知リスナー（AppInitializerProvider のエラーバナー自動解除用）
const setupSuccessListeners = new Set<() => void>();

function markPlayerSetupSuccess(): void {
  isPlayerSetup = true;
  setupSuccessListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // リスナー例外は呼び出し元へ波及させない
    }
  });
}

/**
 * プレイヤーのセットアップ成功を購読する（外部からの ensurePlayerSetup 成功時通知用）。
 */
export function subscribePlayerSetupSuccess(listener: () => void): () => void {
  setupSuccessListeners.add(listener);
  return () => {
    setupSuccessListeners.delete(listener);
  };
}

export function setupPlayer(): Promise<boolean> {
  if (isPlayerSetup) {
    return Promise.resolve(true);
  }

  if (setupPromise) {
    return setupPromise;
  }

  const promise = (async () => {
    try {
      // 新規セットアップ（150MB ディスクキャッシュ + 次曲 1 件先読み）
      // 既にネイティブ側が起動済みの場合のみ setupPlayer の二重呼び出し例外を許容する
      let alreadySetup = false;
      try {
        TrackPlayer.setupPlayer({
          contentType: "music",
          handleAudioBecomingNoisy: true,
          cache: {
            maxSizeBytes: AUDIO_CACHE_MAX_SIZE_BYTES,
            preloading: { window: 1 },
          },
          android: {
            wakeMode: "network",
            taskRemovedBehavior: "stop",
          },
        });
      } catch (setupError) {
        if (!isAlreadyPlayerSetupError(setupError)) {
          throw setupError;
        }
        alreadySetup = true;
      }

      // Android は MediaController 接続完了を待ってからキュー操作・コマンド設定を行う
      if (!alreadySetup && Platform.OS === "android") {
        const nativeReady = await waitForNativePlayerReady();
        if (!nativeReady) {
          console.warn(
            "ネイティブプレイヤーの接続完了通知を受信できませんでした。セットアップを続行します。",
          );
        }
      }

      // VideoPlayer 生成前に動画キャッシュ上限（100MB）を設定
      if (typeof setVideoCacheSizeAsync === "function") {
        await setVideoCacheSizeAsync(VIDEO_CACHE_MAX_SIZE_BYTES).catch(
          () => {},
        );
      }

      // リモートコントロール（ロック画面・通知・カーオーディオ等）はネイティブ処理、
      // フォアグラウンド/バックグラウンドでの JS イベント監視も行うため hybrid を使用
      // setCommands 失敗時は isPlayerServiceRunning() で握りつぶさず再試行可能にする
      TrackPlayer.setCommands({
        capabilities: [
          PlayerCommand.PlayPause,
          PlayerCommand.Next,
          PlayerCommand.Previous,
          PlayerCommand.Seek,
          PlayerCommand.Stop,
        ],
        handling: "hybrid",
      });

      markPlayerSetupSuccess();
      return true;
    } catch (error) {
      console.error("プレイヤーのセットアップに失敗しました:", error);
      throw new Error("プレイヤーのセットアップに失敗しました", { cause: error });
    }
  })();

  const clearInFlight = () => {
    if (setupPromise === promise) {
      setupPromise = null;
    }
  };

  setupPromise = promise;
  void promise.then(clearInFlight, clearInFlight);
  return promise;
}

/**
 * プレイヤーのセットアップ完了を保証する（進行中のセットアップ Promise を共有）
 * コールドスタート直後の再生操作で二重初期化や未初期化エラーを防ぐために使用する。
 */
export function ensurePlayerSetup(): Promise<boolean> {
  return setupPlayer();
}

/**
 * @rntp/player の setupPlayer() が二重呼び出しエラーを投げたかどうかを判定する。
 * Android/iOS の getPlaybackState() は未初期化でも "idle" を返すため、例外有無での判定は行わない。
 */
function isAlreadyPlayerSetupError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /already (?:set up|initialized)/i.test(message);
}

/**
 * プレーヤーサービスのイベントハンドラー登録
 * @description
 * v5 では `playbackService()` は廃止され、イベントリスナーの登録は
 * `registerBackgroundEventHandler`（Android バックグラウンド用）と
 * `addEventListener`（フォアグラウンド用）に分かれています。
 * リモートコントロール操作は `setCommands` の `handling: "hybrid"` により
 * ネイティブが優先処理しつつ、JS 側にもイベントが通知されます。
 *
 * @example
 * ```typescript
 * // アプリケーションのエントリーポイントで一度だけ呼び出す
 * registerPlaybackService();
 * ```
 */
// 登録済みフラグ：二重登録を防ぐ
let isServiceRegistered = false;

export function registerPlaybackService() {
  if (isServiceRegistered) {
    return;
  }
  isServiceRegistered = true;

  try {
    // フォアグラウンドでのイベント監視（再生エラー等）
    TrackPlayer.addEventListener(Event.PlaybackError, (error) => {
      console.error("再生エラーが発生しました:", error);
    });
    // Android バックグラウンド時のイベントハンドラー
    TrackPlayer.registerBackgroundEventHandler(() => async (event) => {
      if (event.type === Event.PlaybackError) {
        console.error("再生エラーが発生しました(バックグラウンド):", event);
      }
    });
  } catch (error) {
    console.error(
      "プレイバックサービスの登録中にエラーが発生しました:",
      error,
    );
    isServiceRegistered = false; // エラー時はリセット
  }
}

// テスト用のリセット関数 (内部状態クリア)
export function __resetPlaybackService() {
  isServiceRegistered = false;
  isPlayerSetup = false;
  setupPromise = null;
  setupSuccessListeners.clear();
}

// 列挙型のエクスポート
export { PlayerCommand };
