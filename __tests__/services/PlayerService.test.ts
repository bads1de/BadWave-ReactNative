import TrackPlayer, { Event, PlayerCommand } from "@rntp/player";
import { setVideoCacheSizeAsync } from "expo-video";
import { Platform } from "react-native";
import { VIDEO_CACHE_MAX_SIZE_BYTES } from "@/lib/audio/videoPlayerConfig";
import {
  setupPlayer,
  ensurePlayerSetup,
  registerPlaybackService,
  waitForNativePlayerReady,
  NATIVE_PLAYER_READY_EVENT,
  __resetPlaybackService,
} from "@/services/PlayerService";

jest.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

jest.mock("@rntp/player", () => ({
  setupPlayer: jest.fn(),
  setCommands: jest.fn(),
  getPlaybackState: jest.fn(),
  play: jest.fn(),
  pause: jest.fn(),
  stop: jest.fn(),
  skipToNext: jest.fn(),
  skipToPrevious: jest.fn(),
  seekTo: jest.fn(),
  addEventListener: jest.fn(),
  registerBackgroundEventHandler: jest.fn(),
  Event: {
    PlaybackState: "playback-state",
    PlaybackError: "playback-error",
    QueueChanged: "event.queue-changed",
    MediaItemTransition: "media-item-transition",
  },
  PlayerCommand: {
    Play: "play",
    Pause: "pause",
    PlayPause: "playPause",
    Next: "next",
    Previous: "previous",
    Seek: "seek",
    Stop: "stop",
  },
}));

describe("PlayerService", () => {
  beforeEach(() => {
    (Platform as { OS: string }).OS = "ios";
    jest.clearAllMocks();
    (TrackPlayer.setupPlayer as jest.Mock).mockReset();
    (TrackPlayer.getPlaybackState as jest.Mock).mockReset();
    __resetPlaybackService();
  });

  describe("setupPlayer", () => {
    it("未セットアップの場合、キャッシュ/先読み設定付きで新規セットアップとコマンド設定を実行する", async () => {
      const result = await setupPlayer();

      expect(result).toBe(true);
      expect(TrackPlayer.setupPlayer).toHaveBeenCalledWith({
        contentType: "music",
        handleAudioBecomingNoisy: true,
        cache: {
          maxSizeBytes: 150 * 1024 * 1024,
          preloading: { window: 1 },
        },
        android: {
          wakeMode: "network",
          taskRemovedBehavior: "stop",
        },
      });
      expect(setVideoCacheSizeAsync).toHaveBeenCalledWith(
        VIDEO_CACHE_MAX_SIZE_BYTES,
      );
      expect(TrackPlayer.setCommands).toHaveBeenCalledWith({
        capabilities: [
          PlayerCommand.PlayPause,
          PlayerCommand.Next,
          PlayerCommand.Previous,
          PlayerCommand.Seek,
          PlayerCommand.Stop,
        ],
        handling: "hybrid",
      });
    });

    it("Android ではネイティブ ready 通知まで setCommands を保留し、通知後に完了する", async () => {
      (Platform as { OS: string }).OS = "android";
      let readyHandler: (() => void) | undefined;
      (TrackPlayer.addEventListener as jest.Mock).mockImplementation(
        (event, handler) => {
          if (event === NATIVE_PLAYER_READY_EVENT) {
            readyHandler = handler;
          }
          return { remove: jest.fn() };
        },
      );

      const setupPromise = setupPlayer();

      expect(TrackPlayer.setupPlayer).toHaveBeenCalledTimes(1);
      expect(TrackPlayer.setCommands).not.toHaveBeenCalled();
      expect(readyHandler).toBeDefined();

      readyHandler!();
      await expect(setupPromise).resolves.toBe(true);
      expect(TrackPlayer.setCommands).toHaveBeenCalledTimes(1);
    });

    it("setVideoCacheSizeAsync が reject しても setupPlayer() は成功する", async () => {
      (setVideoCacheSizeAsync as jest.Mock).mockRejectedValueOnce(
        new Error("Active players exist"),
      );

      await expect(setupPlayer()).resolves.toBe(true);
    });

    it("2回目以降の呼び出しでは再セットアップしない", async () => {
      await setupPlayer();
      (TrackPlayer.setupPlayer as jest.Mock).mockClear();
      (TrackPlayer.setCommands as jest.Mock).mockClear();

      const result = await setupPlayer();

      expect(result).toBe(true);
      expect(TrackPlayer.setupPlayer).not.toHaveBeenCalled();
      expect(TrackPlayer.setCommands).not.toHaveBeenCalled();
    });

    it("セットアップ中に例外が発生し、かつ未初期化の場合はエラーをスローする", async () => {
      (TrackPlayer.setupPlayer as jest.Mock).mockImplementation(() => {
        throw new Error("Setup failed");
      });
      (TrackPlayer.getPlaybackState as jest.Mock).mockImplementation(() => {
        throw new Error("Not initialized");
      });

      await expect(setupPlayer()).rejects.toThrow(
        "プレイヤーのセットアップに失敗しました",
      );
    });

    it("セットアップ中に例外が発生しても、既に起動済みなら成功扱いにする", async () => {
      (TrackPlayer.setupPlayer as jest.Mock).mockImplementation(() => {
        throw new Error("Already initialized");
      });
      // getPlaybackState が例外を投げない = 既に起動済み
      (TrackPlayer.getPlaybackState as jest.Mock).mockReturnValue("ready");

      const result = await setupPlayer();

      expect(result).toBe(true);
    });

    it("getPlaybackState が 'idle' を返しても二重呼び出し以外の setupPlayer エラーは握り潰さず reject する", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      (TrackPlayer.setupPlayer as jest.Mock).mockImplementation(() => {
        throw new Error("Setup failed");
      });
      // @rntp/player v5 の Android/iOS は未初期化でも例外を投げず "idle" を返す
      (TrackPlayer.getPlaybackState as jest.Mock).mockReturnValue("idle");

      await expect(setupPlayer()).rejects.toThrow(
        "プレイヤーのセットアップに失敗しました",
      );
      expect(TrackPlayer.setCommands).not.toHaveBeenCalled();
      errSpy.mockRestore();
    });
  });

  describe("ensurePlayerSetup", () => {
    it("並列呼び出し時は進行中の Promise を共有し TrackPlayer.setupPlayer を 1 回だけ実行する", async () => {
      let resolveVideoCache!: () => void;
      (setVideoCacheSizeAsync as jest.Mock).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveVideoCache = resolve;
          }),
      );

      const p1 = ensurePlayerSetup();
      const p2 = ensurePlayerSetup();
      const p3 = setupPlayer();

      expect(p1).toBe(p2);
      expect(p1).toBe(p3);
      expect(TrackPlayer.setupPlayer).toHaveBeenCalledTimes(1);

      resolveVideoCache();
      await expect(Promise.all([p1, p2, p3])).resolves.toEqual([
        true,
        true,
        true,
      ]);
      expect(TrackPlayer.setupPlayer).toHaveBeenCalledTimes(1);
    });

    it("初回失敗後に setupPromise がクリアされ、再呼び出しでリトライ成功できる", async () => {
      const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      (TrackPlayer.setupPlayer as jest.Mock).mockReset();
      (TrackPlayer.getPlaybackState as jest.Mock).mockReset();
      (TrackPlayer.setupPlayer as jest.Mock).mockImplementationOnce(() => {
        throw new Error("Temporary failure");
      });
      (TrackPlayer.getPlaybackState as jest.Mock).mockImplementationOnce(() => {
        throw new Error("Not initialized");
      });

      await expect(ensurePlayerSetup()).rejects.toThrow(
        "プレイヤーのセットアップに失敗しました",
      );

      await expect(ensurePlayerSetup()).resolves.toBe(true);
      expect(TrackPlayer.setupPlayer).toHaveBeenCalledTimes(2);
      errSpy.mockRestore();
    });
  });

  describe("waitForNativePlayerReady", () => {
    it("Android では専用 ready イベントを受け取るまで待機し、受信後に true で解決する", async () => {
      (Platform as { OS: string }).OS = "android";
      let readyHandler: (() => void) | undefined;
      const remove = jest.fn();
      (TrackPlayer.addEventListener as jest.Mock).mockImplementation(
        (event, handler) => {
          if (event === NATIVE_PLAYER_READY_EVENT) {
            readyHandler = handler;
          }
          return { remove };
        },
      );

      let resolved: boolean | undefined;
      const readyPromise = waitForNativePlayerReady(1000).then((ready) => {
        resolved = ready;
      });
      await Promise.resolve();
      expect(resolved).toBeUndefined();
      expect(readyHandler).toBeDefined();

      readyHandler!();
      await readyPromise;
      expect(resolved).toBe(true);
      expect(remove).toHaveBeenCalledTimes(1);
    });

    it("イベントを受信できない場合はタイムアウトで false を返し、リスナーを解放する", async () => {
      jest.useFakeTimers();
      (Platform as { OS: string }).OS = "android";
      const remove = jest.fn();
      (TrackPlayer.addEventListener as jest.Mock).mockReturnValue({ remove });

      const readyPromise = waitForNativePlayerReady(1000);
      jest.advanceTimersByTime(1000);

      await expect(readyPromise).resolves.toBe(false);
      expect(remove).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });
  });

  describe("registerPlaybackService", () => {
    it("PlaybackErrorイベントリスナーが登録されること", () => {
      registerPlaybackService();

      expect(TrackPlayer.addEventListener).toHaveBeenCalledWith(
        Event.PlaybackError,
        expect.any(Function),
      );
      expect(
        TrackPlayer.registerBackgroundEventHandler,
      ).toHaveBeenCalledWith(expect.any(Function));
    });

    it("イベントリスナーが二重登録されないこと", () => {
      registerPlaybackService();
      registerPlaybackService();

      expect(TrackPlayer.addEventListener).toHaveBeenCalledTimes(1);
      expect(TrackPlayer.registerBackgroundEventHandler).toHaveBeenCalledTimes(1);
    });

    it("PlaybackErrorハンドラがエラーをログ出力すること", () => {
      const consoleErrorSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});
      let errorHandler: ((error: unknown) => void) | undefined;
      (TrackPlayer.addEventListener as jest.Mock).mockImplementation(
        (event, handler) => {
          if (event === Event.PlaybackError) {
            errorHandler = handler;
          }
        },
      );

      registerPlaybackService();

      expect(errorHandler).toBeDefined();
      errorHandler!(new Error("playback error"));
      expect(consoleErrorSpy).toHaveBeenCalled();

      consoleErrorSpy.mockRestore();
    });
  });
});
