import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { renderHook, act } from "@testing-library/react-native";
import TrackPlayer, { type MediaItem } from "@rntp/player";
import {
  usePlayerState,
  useQueueOperations,
} from "@/hooks/audio/TrackPlayer/hooks";
import { useQueueStore } from "@/hooks/audio/TrackPlayer/useQueueStore";
import { useAudioStore } from "@/hooks/stores/useAudioStore";
import Song from "@/types";
import { PlayContext } from "@/hooks/audio/TrackPlayer/types";
import * as utils from "@/hooks/audio/TrackPlayer/utils";

// TrackPlayerのモック
jest.mock("@rntp/player");
const mockedTrackPlayer = TrackPlayer as jest.Mocked<typeof TrackPlayer>;

jest.mock("@/services/PlayerService", () => ({
  ensurePlayerSetup: jest.fn<() => Promise<boolean>>().mockResolvedValue(true),
}));

// utilsのモック
jest.mock("@/hooks/audio/TrackPlayer/utils", () => {
  const actual = jest.requireActual("@/hooks/audio/TrackPlayer/utils") as any;
  return {
    ...actual,
    convertToTracks: jest.fn(),
    safeAsyncOperation: jest.fn(),
    logError: jest.fn(),
    getOfflineStorageService: jest.fn(),
  };
});
const mockedUtils = utils as jest.Mocked<typeof utils>;

describe("TrackPlayer hooks", () => {
  // テスト用のモックデータ
  const mockSongs: Song[] = [
    {
      id: "song-1",
      title: "Test Song 1",
      author: "Test Artist 1",
      image_path: "https://example.com/image1.jpg",
      song_path: "https://example.com/song1.mp3",
      user_id: "test-user",
      created_at: "2023-01-01T00:00:00.000Z",
    },
    {
      id: "song-2",
      title: "Test Song 2",
      author: "Test Artist 2",
      image_path: "https://example.com/image2.jpg",
      song_path: "https://example.com/song2.mp3",
      user_id: "test-user",
      created_at: "2023-01-02T00:00:00.000Z",
    },
    {
      id: "song-3",
      title: "Test Song 3",
      author: "Test Artist 3",
      image_path: "https://example.com/image3.jpg",
      song_path: "https://example.com/song3.mp3",
      user_id: "test-user",
      created_at: "2023-01-03T00:00:00.000Z",
    },
  ];

  const mockTracks: MediaItem[] = mockSongs.map((song) => ({
    mediaId: song.id,
    url: song.song_path,
    title: song.title,
    artist: song.author,
    artworkUrl: song.image_path,
  }));

  const mockContext: PlayContext = {
    type: "playlist",
    id: "playlist-1",
  };

  beforeEach(() => {
    jest.clearAllMocks();

    // ストアをリセット
    useQueueStore.getState().resetQueueState();

    // TrackPlayerのモックをリセット
    mockedTrackPlayer.getQueue.mockReturnValue([]);
    mockedTrackPlayer.getActiveMediaItem.mockReturnValue(null);
    mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(null);
    mockedTrackPlayer.clear.mockReturnValue(undefined);
    mockedTrackPlayer.setMediaItems.mockReturnValue(undefined);
    mockedTrackPlayer.addMediaItems.mockReturnValue(undefined);
    mockedTrackPlayer.insertMediaItems.mockReturnValue(undefined);
    mockedTrackPlayer.removeMediaItems.mockReturnValue(undefined);
    mockedTrackPlayer.skipToIndex.mockReturnValue(undefined);
    mockedTrackPlayer.play.mockReturnValue(undefined);

    // convertToTracksのモックをリセット
    mockedUtils.convertToTracks.mockResolvedValue(mockTracks);

    // safeAsyncOperationのモックをリセット
    mockedUtils.safeAsyncOperation.mockImplementation(
      async <T>(operation: () => Promise<T>): Promise<T | undefined> => {
        try {
          return await operation();
        } catch {
          return undefined;
        }
      }
    );
  });

  describe("usePlayerState", () => {
    it("空の曲配列でsongMapを初期化する", () => {
      const { result } = renderHook(() => usePlayerState({ songs: [] }));

      expect(result.current.songMap).toEqual({});
    });

    it("曲配列からsongMapを正しく生成する", () => {
      const { result } = renderHook(() => usePlayerState({ songs: mockSongs }));

      expect(result.current.songMap).toEqual({
        "song-1": mockSongs[0],
        "song-2": mockSongs[1],
        "song-3": mockSongs[2],
      });
    });

    it("曲が変更されたときにsongMapを更新する", () => {
      const { result, rerender } = renderHook(
        ({ songs }: { songs: Song[] }) => usePlayerState({ songs }),
        {
          initialProps: { songs: mockSongs },
        }
      );

      expect(Object.keys(result.current.songMap)).toHaveLength(3);

      // 曲を追加
      const newSongs = [
        ...mockSongs,
        {
          id: "song-4",
          title: "Test Song 4",
          author: "Test Artist 4",
          image_path: "https://example.com/image4.jpg",
          song_path: "https://example.com/song4.mp3",
          user_id: "test-user",
          created_at: "2023-01-04T00:00:00.000Z",
        },
      ];

      rerender({ songs: newSongs });

      expect(Object.keys(result.current.songMap)).toHaveLength(4);
      expect(result.current.songMap["song-4"]).toBeDefined();
    });

    it("重複するIDの曲を処理する", () => {
      const duplicateSongs = [
        mockSongs[0],
        mockSongs[0], // 重複
        mockSongs[1],
      ];

      const { result } = renderHook(() =>
        usePlayerState({ songs: duplicateSongs })
      );

      // 最後の曲で上書きされる
      expect(Object.keys(result.current.songMap)).toHaveLength(2);
    });
  });

  describe("useQueueOperations", () => {
    const setIsPlaying = jest.fn();

    describe("getQueueState", () => {
      it("初期状態のキュー情報を取得する", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        const state = result.current.getQueueState();

        expect(state.isShuffleEnabled).toBe(false);
        expect(state.originalQueue).toEqual([]);
        expect(state.queue).toEqual([]);
        expect(state.songMap).toEqual({});
        expect(state.lastProcessedTrackId).toBeNull();
        expect(state.currentSongId).toBeNull();
        expect(state.context.type).toBeNull();
      });

      it("状態のコピーを返す（参照ではない）", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        const state1 = result.current.getQueueState();
        const state2 = result.current.getQueueState();

        expect(state1).toEqual(state2);
        expect(state1).not.toBe(state2); // 異なるオブジェクト
      });
    });

    describe("updateQueueState", () => {
      it("キューの状態を更新する", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            currentSongId: "song-1",
          }));
        });

        const state = result.current.getQueueState();
        expect(state.currentSongId).toBe("song-1");
      });

      it("同じcurrentSongIdでは更新しない（最適化）", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            currentSongId: "song-1",
          }));
        });

        const state1 = result.current.getQueueState();

        act(() => {
          result.current.updateQueueState(() => ({
            currentSongId: "song-1", // 同じID
          }));
        });

        const state2 = result.current.getQueueState();

        // 状態は更新されない
        expect(state1).toEqual(state2);
      });

      it("複数のプロパティを同時に更新する", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            currentSongId: "song-1",
            isShuffleEnabled: true,
            lastProcessedTrackId: "song-1",
          }));
        });

        const state = result.current.getQueueState();
        expect(state.currentSongId).toBe("song-1");
        expect(state.isShuffleEnabled).toBe(true);
        expect(state.lastProcessedTrackId).toBe("song-1");
      });
    });

    describe("shuffleQueue", () => {
      beforeEach(() => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(mockTracks[0]);
        mockedTrackPlayer.getQueue.mockReturnValue(mockTracks);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);
        useQueueStore.setState({ queue: mockTracks, originalQueue: mockTracks });
      });

      it("現在の曲を除いてキューをシャッフルする", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.shuffleQueue();
        });

        expect(TrackPlayer.getActiveMediaItem).toHaveBeenCalled();
        expect(TrackPlayer.removeMediaItems).toHaveBeenCalled();
        expect(TrackPlayer.addMediaItems).toHaveBeenCalled();

        const state = result.current.getQueueState();
        expect(state.isShuffleEnabled).toBe(true);
        expect(state.originalQueue).toEqual(mockTracks);
      });

      it("アクティブなトラックがない場合は失敗する", async () => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(null);

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.shuffleQueue();
        });

        expect(TrackPlayer.removeMediaItems).not.toHaveBeenCalled();
      });

      it("シャッフル後のキューに現在の曲が先頭にある", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.shuffleQueue();
        });

        const state = result.current.getQueueState();
        expect(state.queue[0].mediaId).toBe(mockTracks[0].mediaId);
      });

      it("エラー時にisPlayingをfalseに設定する", async () => {
        mockedTrackPlayer.getActiveMediaItem.mockImplementation(() => {
          throw new Error("Test error");
        });

        mockedUtils.safeAsyncOperation.mockImplementation(
          async (operation: any, errorMessage: any, errorHandler: any) => {
            try {
              return await operation();
            } catch (error) {
              if (errorHandler) errorHandler(error);
              return undefined;
            }
          }
        );

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.shuffleQueue();
        });

        expect(setIsPlaying).toHaveBeenCalledWith(false);
      });

      it("activeIndex > 0 の場合も先頭側・後方側の両方を削除して重複を防ぐ", async () => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(mockTracks[1]);
        mockedTrackPlayer.getQueue.mockReturnValue(mockTracks);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(1);

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.shuffleQueue();
        });

        expect(TrackPlayer.removeMediaItems).toHaveBeenCalledWith(2, 3);
        expect(TrackPlayer.removeMediaItems).toHaveBeenCalledWith(0, 1);
      });

      it("重複 mediaId を含むキューでも activeIndex の 1 件のみを先頭に維持し他の重複曲を消さない", async () => {
        const dupA1: MediaItem = { ...mockTracks[0], title: "Dup A1" };
        const dupB: MediaItem = { ...mockTracks[1], title: "Dup B" };
        const dupA2: MediaItem = { ...mockTracks[0], title: "Dup A2" };
        const dupQueue = [dupA1, dupB, dupA2];

        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(dupA2);
        mockedTrackPlayer.getQueue.mockReturnValue(dupQueue);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(2);
        useQueueStore.setState({ queue: dupQueue, originalQueue: dupQueue });

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          const ok = await result.current.shuffleQueue();
          expect(ok).toBe(true);
        });

        const state = result.current.getQueueState();
        expect(state.queue).toHaveLength(3);
        expect(state.queue[0]).toBe(dupA2);
        expect(state.queue.filter((t) => t.mediaId === dupA1.mediaId)).toHaveLength(2);
      });

      it("activeIndex が null の場合はネイティブキューを破壊せず false を返す", async () => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(mockTracks[0]);
        mockedTrackPlayer.getQueue.mockReturnValue(mockTracks);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(null);

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          const ok = await result.current.shuffleQueue();
          expect(ok).toBe(false);
        });

        expect(TrackPlayer.removeMediaItems).not.toHaveBeenCalled();
        expect(TrackPlayer.addMediaItems).not.toHaveBeenCalled();
        expect(result.current.getQueueState().isShuffleEnabled).toBe(false);
      });

      it("ensurePlayerSetup 待機中に別操作が走った場合、古い shuffleQueue は上書きしない", async () => {
        const playerService = jest.requireMock(
          "@/services/PlayerService",
        ) as { ensurePlayerSetup: jest.Mock<() => Promise<boolean>> };
        let resolveSetup!: (v: boolean) => void;
        playerService.ensurePlayerSetup.mockImplementationOnce(
          () =>
            new Promise<boolean>((resolve) => {
              resolveSetup = resolve;
            }),
        );

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let shufflePromise!: Promise<boolean | undefined>;
        act(() => {
          shufflePromise = result.current.shuffleQueue();
        });

        // 待機中に新規コンテキストでキューが更新される
        await act(async () => {
          await result.current.updateQueueWithContext(
            mockSongs,
            mockContext,
            1,
          );
        });

        mockedTrackPlayer.removeMediaItems.mockClear();
        mockedTrackPlayer.addMediaItems.mockClear();

        await act(async () => {
          resolveSetup(true);
          const ok = await shufflePromise;
          expect(ok).toBe(false);
        });

        expect(TrackPlayer.removeMediaItems).not.toHaveBeenCalled();
        expect(TrackPlayer.addMediaItems).not.toHaveBeenCalled();
        expect(result.current.getQueueState().isShuffleEnabled).toBe(false);
      });
    });

    describe("unshuffleQueue", () => {
      beforeEach(() => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(mockTracks[1]);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(1);
        mockedTrackPlayer.getQueue.mockReturnValue(mockTracks);
        useQueueStore.setState({ queue: mockTracks });
      });

      it("元のキュー順序に戻す", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        // まずシャッフルする
        await act(async () => {
          result.current.updateQueueState(() => ({
            originalQueue: mockTracks,
            isShuffleEnabled: true,
          }));
        });

        await act(async () => {
          await result.current.unshuffleQueue();
        });

        expect(TrackPlayer.removeMediaItems).toHaveBeenCalled();
        expect(TrackPlayer.addMediaItems).toHaveBeenCalled();

        const state = result.current.getQueueState();
        expect(state.isShuffleEnabled).toBe(false);
      });

      it("originalQueueが空の場合は失敗する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.unshuffleQueue();
        });

        expect(TrackPlayer.removeMediaItems).not.toHaveBeenCalled();
      });

      it("現在の曲がoriginalQueueにない場合は失敗する", async () => {
        useQueueStore.setState({ queue: [] });
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue({
          mediaId: "unknown-song",
          url: "test.mp3",
          title: "Unknown",
          artist: "Unknown",
        });

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          result.current.updateQueueState(() => ({
            originalQueue: mockTracks,
          }));
        });

        await act(async () => {
          await result.current.unshuffleQueue();
        });

        expect(TrackPlayer.removeMediaItems).not.toHaveBeenCalled();
      });

      it("現在の曲より後の曲のみをキューに追加する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          result.current.updateQueueState(() => ({
            originalQueue: mockTracks,
          }));
        });

        await act(async () => {
          await result.current.unshuffleQueue();
        });

        // TrackPlayer.addMediaItemsが呼ばれた引数を確認
        const addCalls = mockedTrackPlayer.addMediaItems.mock.calls;
        if (addCalls.length > 0) {
          const addedTracks = addCalls[addCalls.length - 1][0] as unknown as MediaItem[];
          // song-1（インデックス1）より後の曲のみが追加される
          expect(addedTracks).toHaveLength(mockTracks.length - 2);
          expect(addedTracks[0].mediaId).toBe(mockTracks[2].mediaId);
        }
      });

      it("重複 mediaId を含むキューの 2 回目出現を再生中に解除すると 2 回目の直後に戻る", async () => {
        const dupA1: MediaItem = { ...mockTracks[0], title: "Dup A1" };
        const dupB: MediaItem = { ...mockTracks[1], title: "Dup B" };
        const dupA2: MediaItem = { ...mockTracks[0], title: "Dup A2" };
        const dupC: MediaItem = { ...mockTracks[2], title: "Dup C" };
        const original = [dupA1, dupB, dupA2, dupC];

        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(dupA2);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            originalQueue: original,
            queue: [dupA2, dupB, dupA1, dupC],
            isShuffleEnabled: true,
          }));
        });

        await act(async () => {
          const ok = await result.current.unshuffleQueue();
          expect(ok).toBe(true);
        });

        const state = result.current.getQueueState();
        expect(state.queue).toEqual([dupA2, dupC]);
      });
    });

    describe("toggleShuffle", () => {
      beforeEach(() => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(mockTracks[0]);
        mockedTrackPlayer.getQueue.mockReturnValue(mockTracks);
        mockedTrackPlayer.getActiveMediaItemIndex.mockReturnValue(0);
        useQueueStore.setState({ queue: mockTracks, originalQueue: mockTracks });
      });

      it("シャッフルが無効な場合は有効にする", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let shuffleState: boolean | undefined;
        await act(async () => {
          shuffleState = await result.current.toggleShuffle();
        });

        expect(shuffleState).toBe(true);
        const state = result.current.getQueueState();
        expect(state.isShuffleEnabled).toBe(true);
      });

      it("シャッフルが有効な場合は無効にする", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          result.current.updateQueueState(() => ({
            isShuffleEnabled: true,
            originalQueue: mockTracks,
          }));
        });

        let shuffleState: boolean | undefined;
        await act(async () => {
          shuffleState = await result.current.toggleShuffle();
        });

        expect(shuffleState).toBe(false);
        const state = result.current.getQueueState();
        expect(state.isShuffleEnabled).toBe(false);
      });

      it("shuffleQueue / unshuffleQueue が false を返したとき状態を反転せず元を維持する", async () => {
        mockedTrackPlayer.getActiveMediaItem.mockReturnValue(null);
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let shuffleState: boolean | undefined;
        await act(async () => {
          shuffleState = await result.current.toggleShuffle();
        });
        expect(shuffleState).toBe(false);

        act(() => {
          result.current.updateQueueState(() => ({
            isShuffleEnabled: true,
            originalQueue: [],
          }));
        });
        await act(async () => {
          shuffleState = await result.current.toggleShuffle();
        });
        expect(shuffleState).toBe(true);
      });
    });

    describe("updateQueueWithContext", () => {
      it("新しいコンテキストでキューを更新する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.updateQueueWithContext(
            mockSongs,
            mockContext,
            0
          );
        });

        expect(utils.convertToTracks).toHaveBeenCalledWith(mockSongs);
        expect(TrackPlayer.setMediaItems).toHaveBeenCalledWith(mockTracks, 0);
        expect(TrackPlayer.play).toHaveBeenCalled();
        expect(setIsPlaying).toHaveBeenCalledWith(true);

        const state = result.current.getQueueState();
        expect(state.context).toEqual(mockContext);
        expect(state.currentSongId).toBe(mockTracks[0].mediaId);
      });

      it("指定されたインデックスから再生を開始する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.updateQueueWithContext(
            mockSongs,
            mockContext,
            1
          );
        });

        expect(TrackPlayer.setMediaItems).toHaveBeenCalledWith(mockTracks, 1);

        const state = result.current.getQueueState();
        expect(state.currentSongId).toBe(mockTracks[1].mediaId);
      });

      it("空の曲配列の場合は失敗する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.updateQueueWithContext([], mockContext, 0);
        });

        expect(TrackPlayer.setMediaItems).not.toHaveBeenCalled();
      });

      it("キュー更新時に useAudioStore の shuffle を false にリセットする", async () => {
        useAudioStore.getState().setShuffle(true);
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.updateQueueWithContext(mockSongs, mockContext, 0);
        });

        expect(useAudioStore.getState().shuffle).toBe(false);
      });

      it("古いキュー更新が後から解決しても最新世代を優先しスキップする", async () => {
        let resolveFirst!: (tracks: MediaItem[]) => void;
        let resolveSecond!: (tracks: MediaItem[]) => void;

        mockedUtils.convertToTracks
          .mockImplementationOnce(
            () =>
              new Promise<MediaItem[]>((resolve) => {
                resolveFirst = resolve;
              }),
          )
          .mockImplementationOnce(
            () =>
              new Promise<MediaItem[]>((resolve) => {
                resolveSecond = resolve;
              }),
          );

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let p1!: Promise<boolean | undefined>;
        let p2!: Promise<boolean | undefined>;
        act(() => {
          p1 = result.current.updateQueueWithContext([mockSongs[0]], mockContext, 0);
          p2 = result.current.updateQueueWithContext(mockSongs, mockContext, 1);
        });

        await act(async () => {
          resolveSecond(mockTracks);
          expect(await p2).toBe(true);
          resolveFirst([mockTracks[0]]);
          expect(await p1).toBe(false);
        });

        expect(TrackPlayer.setMediaItems).toHaveBeenCalledTimes(1);
        expect(TrackPlayer.setMediaItems).toHaveBeenCalledWith(mockTracks, 1);
      });

      it("3連続のキュー更新が順不同で解決しても最新世代のみ適用される", async () => {
        let resolve1!: (tracks: MediaItem[]) => void;
        let resolve2!: (tracks: MediaItem[]) => void;
        let resolve3!: (tracks: MediaItem[]) => void;

        mockedUtils.convertToTracks
          .mockImplementationOnce(
            () => new Promise<MediaItem[]>((resolve) => { resolve1 = resolve; }),
          )
          .mockImplementationOnce(
            () => new Promise<MediaItem[]>((resolve) => { resolve2 = resolve; }),
          )
          .mockImplementationOnce(
            () => new Promise<MediaItem[]>((resolve) => { resolve3 = resolve; }),
          );

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let p1!: Promise<boolean | undefined>;
        let p2!: Promise<boolean | undefined>;
        let p3!: Promise<boolean | undefined>;
        act(() => {
          p1 = result.current.updateQueueWithContext([mockSongs[0]], mockContext, 0);
          p2 = result.current.updateQueueWithContext([mockSongs[1]], mockContext, 0);
          p3 = result.current.updateQueueWithContext(mockSongs, mockContext, 2);
        });

        await act(async () => {
          resolve3(mockTracks);
          expect(await p3).toBe(true);
          resolve1([mockTracks[0]]);
          expect(await p1).toBe(false);
          resolve2([mockTracks[1]]);
          expect(await p2).toBe(false);
        });

        expect(TrackPlayer.setMediaItems).toHaveBeenCalledTimes(1);
        expect(TrackPlayer.setMediaItems).toHaveBeenCalledWith(mockTracks, 2);
      });
    });

    describe("addToQueue", () => {
      it("アクティブ位置より前に挿入した場合、activeIndex を追加件数分シフトする", async () => {
        mockedUtils.convertToTracks.mockResolvedValueOnce([mockTracks[2]]);
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            queue: [mockTracks[0], mockTracks[1]],
            originalQueue: [mockTracks[0], mockTracks[1]],
            activeIndex: 1,
          }));
        });

        await act(async () => {
          await result.current.addToQueue([mockSongs[2]], 1);
        });

        expect(result.current.getQueueState().activeIndex).toBe(2);
      });

      it("activeIndex が -1 の不正値でも追加時に増加させない", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            queue: [mockTracks[0]],
            originalQueue: [mockTracks[0]],
            activeIndex: -1,
          }));
        });

        await act(async () => {
          await result.current.addToQueue([mockSongs[2]], 0);
        });

        expect(result.current.getQueueState().activeIndex).toBe(-1);
      });

      it("キューに曲を追加し、同期 TrackPlayer.getQueue() を呼ばず JS 側ストアを更新する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        await act(async () => {
          await result.current.addToQueue(mockSongs);
        });

        expect(utils.convertToTracks).toHaveBeenCalledWith(mockSongs);
        expect(TrackPlayer.addMediaItems).toHaveBeenCalledWith(mockTracks);
        expect(TrackPlayer.getQueue).not.toHaveBeenCalled();
        const state = result.current.getQueueState();
        expect(state.queue).toEqual(mockTracks);
        expect(state.songMap[mockSongs[0].id]).toEqual(mockSongs[0]);
      });

      it("指定されたインデックスの前に曲を挿入する", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            queue: [mockTracks[0], mockTracks[1]],
            originalQueue: [mockTracks[0], mockTracks[1]],
          }));
        });

        await act(async () => {
          await result.current.addToQueue(mockSongs, 1);
        });

        expect(TrackPlayer.insertMediaItems).toHaveBeenCalledWith(1, mockTracks);
      });

      it("範囲外の insertBeforeIndex はキュー長にクランプしシャッフル時の originalQueue を維持する", async () => {
        (
          utils.convertToTracks as jest.MockedFunction<
            typeof utils.convertToTracks
          >
        ).mockResolvedValueOnce([mockTracks[2]]);
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            isShuffleEnabled: true,
            queue: [mockTracks[1]],
            originalQueue: [mockTracks[0], mockTracks[1]],
          }));
        });

        await act(async () => {
          await result.current.addToQueue([mockSongs[2]], 99);
        });

        expect(TrackPlayer.insertMediaItems).toHaveBeenCalledWith(1, [
          mockTracks[2],
        ]);
        const state = result.current.getQueueState();
        expect(state.originalQueue).toEqual([
          mockTracks[0],
          mockTracks[1],
          mockTracks[2],
        ]);
      });
    });

    describe("getCurrentContext", () => {
      it("現在のコンテキスト情報を取得する", () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        act(() => {
          result.current.updateQueueState(() => ({
            context: mockContext,
          }));
        });

        const context = result.current.getCurrentContext();
        expect(context).toEqual(mockContext);
      });
    });

    describe("resetQueue", () => {
      it("キューの状態を完全にリセットする", async () => {
        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        // まず状態を設定
        act(() => {
          result.current.updateQueueState(() => ({
            isShuffleEnabled: true,
            originalQueue: mockTracks,
            queue: mockTracks,
            songMap: { "song-1": mockSongs[0] },
            currentSongId: "song-1",
            context: mockContext,
          }));
        });

        await act(async () => {
          await result.current.resetQueue();
        });

        expect(TrackPlayer.clear).toHaveBeenCalled();

        const state = result.current.getQueueState();
        expect(state.isShuffleEnabled).toBe(false);
        expect(state.originalQueue).toEqual([]);
        expect(state.queue).toEqual([]);
        expect(state.songMap).toEqual({});
        expect(state.lastProcessedTrackId).toBeNull();
        expect(state.currentSongId).toBeNull();
        expect(state.context.type).toBeNull();
      });

      it("updateQueueWithContext の convertToTracks 待機中に resetQueue が呼ばれたら古い更新を破棄する", async () => {
        let resolveTracks!: (tracks: MediaItem[]) => void;
        mockedUtils.convertToTracks.mockImplementationOnce(
          () =>
            new Promise<MediaItem[]>((resolve) => {
              resolveTracks = resolve;
            }),
        );

        const { result } = renderHook(() => useQueueOperations(setIsPlaying));

        let updatePromise!: Promise<boolean | undefined>;
        act(() => {
          updatePromise = result.current.updateQueueWithContext(
            mockSongs,
            mockContext,
            0,
          );
        });

        await act(async () => {
          await result.current.resetQueue();
        });

        await act(async () => {
          resolveTracks(mockTracks);
          const ok = await updatePromise;
          expect(ok).toBe(false);
        });

        expect(TrackPlayer.setMediaItems).not.toHaveBeenCalled();
        expect(TrackPlayer.play).not.toHaveBeenCalled();
      });
    });
  });
});
