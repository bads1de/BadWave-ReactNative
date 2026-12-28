# 追加最適化監査レポート・実行計画（badwave-mobile）

- 作成日: 2026-12-19
- 最終更新: 2026-12-28（事後監査で判明したネイティブ初期化・同期ページ取得・キャッシュ整合・GC 競合のハードニング修正を反映）
- 対象リポジトリ: `badwave-mobile`（Expo SDK 57 / React Native 0.86.3）
- 進捗状況: **Stage 1〜4 実装・自動検証・Prebuild 設定確認完了 / 2026-12-28 事後ハードニング修正済み** / 実機スモークテスト（および実機確認後の `production` Tree Shaking 展開判断）待ち
- 前提:
  - **Phase A（JS・アセット中心 / ネイティブ再ビルド不要）は完了済み**
  - **Phase B（[`docs/phase-b-optimization-plan.md`](./phase-b-optimization-plan.md) — 未使用依存整理・Gradle / R8・Prebuild 再生成）は計画済み**
- 監査対象: Phase A・Phase B でカバーされていない**さらなる最適化ポイント**を 4 領域（データ層・SQLite・Sync / UI・レンダリング / オーディオ・動画・DL / バンドル・ビルド・React Compiler）にわたって網羅監査し、実コード・`node_modules`・Android ネイティブ実装・ESLint・ソースマップ VLQ 解析で全件裏取り済み。

---

## 監査サマリーと実測ベースライン

### 検証結果の概要

| 区分 | 件数 | 内訳・備考 |
| --- | ---: | --- |
| 原報告（4 領域合計） | 48 件 | Data 15 / UI 14 / Media 10 / Bundle 9 |
| **採用（重複統合後）** | **32 件** | **Tier 1: 14 件 / Tier 2: 13 件 / Tier 3: 5 件** |
| 除外・確認済み（見送り含む） | 22 件 | Phase A/B 重複 4 / 誤検知・問題なし確認済 12 / 費用対効果低 6 |

本監査の裏取り過程では、単なる性能改善に留まらない**実バグ・クラッシュ要因**も併せて特定している。

- **Drizzle 同期トランザクションの空振り**（T1-1）: 全 5 ファイル 7 箇所で `BEGIN; COMMIT;` が 1 文目実行前に完了し、ロールバック不能＋個別 autocommit 化
- **未ログイン時のプレイリスト削除 UI 露出**（T1-14）: `undefined === undefined` が `true` となり非オーナーにも削除操作が露出
- **空画像プレイリストの永久不可視**（T2-9）: `PlaylistItem` の `onLoad` 未発火によりタイトル含めカード全体が `opacity: 0` で非表示
- **`NetworkStatusBar` の初回スライドイン破損**（T1-14）: マウント直後に `slideAnimRef.current` を差し替えているためアニメーション対象が乖離
- **OnRepeat のプリロード破綻＆バックグラウンド音声リーク**（T1-9）: `memo` 比較の `isPreloading` 欠落、および `VideoView` 未接続 `audioPlayer` の BG 継続再生
- **SQLite バインド変数上限超過クラッシュ**（T2-2）: `songs`（16 カラム）無チャンク Upsert が約 2,048 曲で `SQLITE_MAX_VARIABLE_NUMBER` (32,766) を超過
- **リトライ時の PostgREST `order` パラメータ破損**（T3-4）: `useSyncTrendSongs` のビルダー再利用によりリトライ毎に `order=count.desc,count.desc` へミューテート

### 実測ベースライン（Phase A 完了後 / Android 本番 JS バンドル）

計測コマンド: `npx expo export --platform android --no-bytecode --dump-sourcemap`

- **総モジュール数**: `4,259 modules`
- **縮小後 JS サイズ**: `5,646,463 B`（5.38 MiB / Hermes `.hbc` 換算 約 `8.1 MB`）
- **React Compiler 実適用状況**: `babel-preset-expo` 内包 `babel-plugin-react-compiler@1.0.0` によるロガー実測で **101 モジュール（132 関数）成功** / **17 アクティブファイル（33 件 `CompileError`）がサイレント bailout**

| 上位パッケージ（ソースマップ VLQ 実測 / マップ率 88.7%） | モジュール数 | 縮小後 JS サイズ | 占有率 |
| --- | ---: | ---: | ---: |
| `lucide-react-native` | 1,549 | 1,214.7 KB | 22.03% |
| `react-native-reanimated` | 295 | 738.4 KB | 13.39% |
| `react-native` | 448 | 566.4 KB | 10.27% |
| `expo-router` | 384 | 444.9 KB | 8.07% |
| アプリ本体全コード | 197 | 361.5 KB | 6.56% |
| `date-fns` | 304 | 162.5 KB | 2.95% |
| `drizzle-orm` | 112 | 147.3 KB | 2.67% |
| `@expo/ui`（`StackToolbar` 経由） / `@expo/devtools` | 81 / 13 | 65.9 KB / 14.3 KB | 1.19% / 0.26% |

| 主要アセット（計 42 ファイル） | サイズ | 備考 |
| --- | ---: | --- |
| `MaterialSymbols_400Regular.ttf` | 967 KB (`966,544 B`) | 最大単一アセット（未使用だが `expo-router` 経由で強制同梱） |
| ジャンル画像 8 枚 (`assets/images/*.jpg`) | 1.01 MiB (`1,061,604 B`) | 全枚 1408×768 px JPEG（`ElectroHouse.jpg` 単体 271.7 KB） |
| `Ionicons.ttf` | 390 KB | 残存 13 ファイルのみで使用 |
| Google Fonts 5 ウェイト | 約 304 KB | Phase A でサブパス最適化済み |

---

## 採用した最適化ポイント一覧（全 32 件）

### Tier 1（最優先：14 件 — 高インパクト × 即効／バグ・クラッシュ・常時負荷直結）

#### T1-1. [Data/SQLite] `db.transaction(async (tx) => ...)` の空振り修正（全 5 ファイル 7 箇所）

- **箇所**:
  - `hooks/sync/useSyncLikedSongs.ts:36-38, 42-70`
  - `hooks/sync/useSyncPlaylists.ts:38-40, 44-114`
  - `actions/song/toggleLike.ts:57-68, 86-101`
  - `actions/playlist/deletePlaylist.ts:46-54`
  - `actions/auth/clearUserLocalData.ts:14-19`
  - 裏付け: `node_modules/drizzle-orm/expo-sqlite/session.js:30-42`, `node_modules/drizzle-orm/query-promise.js:20-22`
- **現状の問題**: `drizzle(expoDb)` の `ExpoSQLiteSession` は同期専用であり、`transaction(fn)` は `BEGIN` → `fn(tx)`（同期呼出）→ `COMMIT` を同期実行する。`async` コールバック内で `await tx.insert(...)` するとマイクロタスクへ退避するため、**1 文目実行前に空の `BEGIN; COMMIT;` が完了**し、後続の全クエリがトランザクション外で個別 autocommit 実行されロールバック不能になっている。
- **改善案**: `db.transaction((tx) => { tx.insert(...).run(); tx.delete(...).run(); })` の同期コールバック＋`.run()` 形式へ修正する（大量バッチ書き込みは T2-2 のチャンク化または `expoDb.withExclusiveTransactionAsync` + `runAsync` を併用）。
- **期待効果**: **High**（複数書き込みの WAL コミット I/O 削減＋原子性・ロールバック保証の復旧）
- **副作用・注意点**: 単体テスト 4 件（`useSyncLikedSongs.test.tsx`, `useSyncPlaylists.test.tsx`, `toggleLike.test.ts`, `deletePlaylist.test.ts`）の `db.transaction` モックが `async` コールバック＆`.run()` なし前提のため同時更新が必要。

#### T1-2. [Data/Cache] `PersistQueryClientProvider` へ `shouldDehydrateQuery` を追加（SQLite 二重永続化・JS ブロック解消）

- **箇所**:
  - `providers/QueryProvider.tsx:46-52`
  - `lib/storage/mmkv-persister.ts:7-15`（`createSyncStoragePersister`, `throttleTime: 1000`, 単一キー `"TANSTACK_QUERY_CACHE"`）
- **現状の問題**: `dehydrateOptions` 未指定のため、既に SQLite に永続化されている全データ（`lyrics` 含む全曲・プレイリスト・DL 状態）や一時的な検索結果・`sync` 状態まで単一 MMKV キーに毎回同期 `JSON.stringify`（1 秒スロットル）＆起動時同期 `JSON.parse` されている。さらに `useGetLocalSongs` 等の `staleTime: Infinity` と重なり、24 時間以内の古い MMKV キャッシュが残ると再起動時に最新 SQLite を読み直さない整合性リスクもある。
- **改善案**: `persistOptions.dehydrateOptions.shouldDehydrateQuery` を追加し、SQLite に存在しない純粋なリモートクエリ（`user`, `getPublicPlaylists`, `topPlayedSongs`, `songsByGenre` 等）のみを永続化対象とする。`"local"`, `"sync"`, `"search"`, `likedSongs`, `playlists`, `playlistById`, `playlistSongs`, `downloadedSongs`, `downloadStatus`, `storageSize` は除外する。
- **期待効果**: **High**（起動時 `JSON.parse` 短縮、操作・同期中の JS スレッドフリーズ解消、メモリ/ストレージ削減、SQLite との二重キャッシュ不整合解消）
- **副作用・注意点**: `QueryProvider.test.tsx` の `persistOptions` 検証の更新が必要。

#### T1-3. [Data/Cold Start] コールドスタート直列ブロック解消（`resumePausedMutations`・`setupPlayer`・`SplashScreen`）

- **箇所**:
  - `providers/QueryProvider.tsx:53, 83-85`（裏付け: `PersistQueryClientProvider.js:30-33`）
  - `providers/AppInitializerProvider.tsx:24-108`
  - `app/_layout.tsx:66-74`
- **現状の問題**:
  1. `PersistQueryClientProvider` は `onSuccess` の Promise 解決まで `isRestoring = true` を維持するため、`await queryClient.resumePausedMutations()` がオフライン復帰時にネットワーク完了までローカル SQLite を含む全 `useQuery` をブロックする。
  2. `AppInitializerProvider:99` が `setupPlayer()` 完了まで `<Stack>` と `SyncProvider` を全面ブロックしており、SplashScreen 解除直後に `Initializing...` スピナーがチラつく（※Google Fonts 読込自体は Phase B Step 3 と重複のため対象外）。
- **改善案**: `resumePausedMutations()` を `void queryClient.resumePausedMutations().catch(...)` で非ブロッキング化する。`AppInitializerProvider` のゲート条件を `isMigrated` のみに変更し、`setupPlayer()` は並列バックグラウンド実行＋初回再生時に `ensurePlayerSetup()` Promise 待機へ移行する。DB マイグレーション完了と `SplashScreen.hideAsync()` を協調させる。
- **期待効果**: **High**（コールドスタート TTI 短縮、オフライン復帰時の全クエリ停止解消、起動スピナーのチラつき除去）
- **副作用・注意点**: 起動直後の再生タップ対策として `PlayerService` / `useAudioPlayer` 側で `ensurePlayerSetup()` 待機が必須。`AppInitializerProvider.test.tsx` のプレイヤーエラー時 Retry UI 要件との整合を確認すること。

#### T1-4. [UI/Zustand] `currentSong` オブジェクト購読の排除（最大 7 画面＋`HomeScreen` の曲切替一斉再レンダリング根絶）

- **箇所**:
  - `hooks/common/useContentBottomPadding.ts:20`（呼出元: `index.tsx`, `search.tsx`, `account.tsx`, `genre/[genre].tsx`, `playlist/[playlistId].tsx`, `LibraryLikedSection.tsx`, `LibraryPlaylistsSection.tsx`, `HomeSkeleton.tsx`）
  - `app/(tabs)/index.tsx:36, 43, 94-100, 241-244`
  - `app/(tabs)/song/[songId].tsx:59`
- **現状の問題**: `useContentBottomPadding` が `state.currentSong`（オブジェクト参照）を購読しているため、曲切替のたびに `miniPlayerVisible` の真偽値が変わらなくてもマウント済み全画面が一斉再レンダリングされる。さらに `HomeScreen` の `recentListStyle` は `styles.songsContainer` が既に `paddingVertical: 10` を持つため `{ paddingBottom: 10 }` 上書きが**完全な No-op** なのに、`currentSong` と `showPlayer` を直接購読して `HomeScreen` 全体を再評価している。
- **改善案**: `useContentBottomPadding` を `useAudioStore((s) => s.currentSong !== null)`、`song/[songId].tsx:59` を `useAudioStore((s) => s.currentSong?.id === songId)` のプリミティブ boolean セレクタへ変更する。`app/(tabs)/index.tsx` から不要な `showPlayer` / `currentSong` 購読と `recentListStyle` を丸ごと削除し、`styles.songsContainer` を直接渡す。
- **期待効果**: **High**（実装コスト・リスク極小で、曲切替時の最大 7〜8 画面分の不要な再調停を完全に排除）
- **副作用・注意点**: テストの `useAudioStore` モックがセレクタ関数を引数として実行する実装になっているか確認するのみ。

#### T1-5. [UI/Animation] `SongItem` の `<MarqueeText>` 常時 60/120fps `useFrameCallback` ＋水平 `ScrollView` ネスト＆`LibraryLikedSection` 強制再マウント解消

- **箇所**:
  - `components/item/SongItem.tsx:148-156`
  - `components/common/MarqueeText.tsx:31-40`
  - `components/library/LibraryLikedSection.tsx:30-78`
  - 裏付け: `node_modules/@animatereactnative/marquee/src/index.tsx:113-163, 203-239`
- **現状の問題**: `@animatereactnative/marquee` はカード 1 枚ごとに (1) 常時 60/120fps `useFrameCallback(..., true)`、(2) `onLayout` 後の `runOnJS(setCloneTimes)` による追加再レンダリング、(3) 非表示の水平 `Animated.ScrollView`（水平 `FlashList` 内ネスト）、(4) 3〜4 個のアニメーションクローンを生成し、別タブ表示中も裏で動き続ける。`LibraryLikedSection` の `setIsScrolling` 回避策は逆にスクロール開始・停止 350ms 後に全可視カードを一括アンマウント／再マウントさせコマ落ちを悪化させており、さらに `MarqueeText.tsx:39` の非アニメ `<Text>` に `numberOfLines={1}` がないため高さがガタつく。
- **改善案**:
  - **推奨案**: `SongItem` のタイトル表示を `ListItem` 等と同じ `<Text numberOfLines={1} ellipsizeMode="tail">` に統一し（`MarqueeText` は画面内単一表示のプレイヤー系に限定）、`LibraryLikedSection` の `isScrolling` state・タイマー・スクロールハンドラを削除する。
  - **代替案（マーキー維持時）**: `MarqueeRef.start()`/`stop()` と `useIsFocused()` でアンマウントせず停止制御し、`MarqueeText.tsx:39` に `numberOfLines={1}` を追加する。
- **期待効果**: **High**（ホーム・ライブラリの常時 UI スレッド負荷、スクロールジャンク、非アクティブタブでのバッテリー消費を大幅削減）
- **副作用・注意点**: 推奨案はカード上で長い曲名が省略表示（`...`）になる UI 変更を伴う。`SongItem.test.tsx`・`LibraryLikedSection.test.tsx` の更新が必要。

#### T1-6. [UI/Search] `useSearchScreen` の未使用 `rawQuery` による 1 キー入力毎の全画面再レンダリング解消

- **箇所**:
  - `hooks/common/useSearchScreen.ts:26, 93, 102`
  - `app/(tabs)/search.tsx:48, 104`
- **現状の問題**: `rawQuery` はどこからも参照されていないにもかかわらず（102 行目は `debouncedQuery` を使用）、`SearchBar` の `onInputChange={setRawQuery}` に渡されている。結果として 1 文字入力するたびに `SearchScreen` 全体（Header・TabSwitcher・履歴・検索結果 `FlashList`）が再レンダリングされ、`SearchBar` 側のデバウンス隔離が破綻している。
- **改善案**: 未使用の `rawQuery` / `setRawQuery` と `app/(tabs)/search.tsx:104` の `onInputChange` を削除する（1 文字入力で即時履歴非表示にする仕様へ戻す場合も、`hasRawInput: boolean` の 0↔1 遷移のみ更新する）。
- **期待効果**: **High**（検索入力中のキー入力毎の全画面再レンダリング・タイピング遅延を解消）
- **副作用・注意点**: `useSearchScreen.test.ts` のアサーション調整が必要。

#### T1-7. [UI/List] `PlaylistDetailScreen` の `ListHeaderComponent` / `ListEmptyComponent` 関数渡しによるヘッダー丸ごと再マウント修正

- **箇所**:
  - `app/(tabs)/playlist/[playlistId].tsx:161-303, 309-326, 345, 348`
  - 副作用連携: `components/playlist/RenamePlaylistModal.tsx:32`
  - 裏付け: `node_modules/@shopify/flash-list/dist/recyclerview/utils/componentUtils.js:29-39`
- **現状の問題**: 依存配列付きの `useCallback` 関数（`renderHeader` / `renderEmpty`）をそのまま `ListHeaderComponent` / `ListEmptyComponent` に渡しているため、FlashList が関数を `React.createElement(component)` としてコンポーネント型扱いする。曲削除・リネーム・公開切替・バックグラウンド同期のたびにヘッダーサブツリー全体・ヒーロー画像・`PlaylistOptionsMenu` 内 4 モーダル状態が強制破棄・再マウントされている。
- **改善案**: ヘッダーと空表示を独立したトップレベルコンポーネント `PlaylistDetailHeader` / `PlaylistDetailEmpty` へ切り出し、React Element（`<PlaylistDetailHeader ... />`）として渡す。
- **期待効果**: **High**（ヒーロー画像のチラつき・再デコード解消、リスト更新時の全ヘッダー再構築排除、モーダル途中強制閉鎖バグ解消）
- **副作用・注意点**: ヘッダーが再マウントされなくなることで、`RenamePlaylistModal.tsx:32` の `useState(currentTitle || "")` が古いタイトルを保持し続ける潜在バグが顕在化する。**必ず `RenamePlaylistModal` の `visible` 条件マウントまたは `currentTitle` 同期修正とセットで実施すること。**

#### T1-8. [Media/Progress] `useProgress` の一時停止中・バックグラウンド中・非再生曲詳細画面での 2〜15Hz 同期ブロッキングポーリング撤廃＆歌詞二分探索化

- **箇所**:
  - `components/player/MiniPlayer.tsx:117-148`（active `0.5s` / BG `5s`）
  - `components/player/PlayerProgress.tsx:22-40`（active `0.2s` / BG `5s`）
  - `components/player/lyric.tsx:204-251, 326-352`（active `0.1s` / BG `5s`）
  - `app/(tabs)/song/[songId].tsx:224-230`
  - 裏付け: `node_modules/@rntp/player/android/.../TrackPlayerModule.kt` の `getProgress()` / `MainThreadMediaController.kt:37-43`
- **現状の問題**: Android `@rntp/player` の `getProgress()` は `@ReactMethod(isBlockingSynchronousMethod = true)` + `controller.sync`（`FutureTask.get()`）で毎 tick Android UI メインスレッドを同期ブロックする。にもかかわらず一時停止中も 2〜15Hz、バックグラウンド中も 5 秒周期で起床し続け、さらに `song/[songId].tsx` で別曲（`isCurrentTrack === false`）や非フォーカス時も 10Hz で `useProgress(0.1)` と O(N) 線形探索＋全歌詞行 `.map()` が回り続ける。
- **改善案**: 単一 `AppState` 管理の共通フック `usePlaybackProgress({ intervalMs, enabled })` を導入し、`isPlaying && appState === "active"`（かつ `isCurrentTrack && isFocused`・オーバーレイ非被覆）時のみポーリングし、停止・バックグラウンド時は完全停止（状態変化・シーク直後のみ 1 回同期）する。`SyncedLyricsContent` は `activeIndex` のみを state 化し、タイマーコールバック内で二分探索（O(log N)）して行変化時のみ更新する。
- **期待効果**: **High**（一時停止・BG 時 CPU/バッテリー負荷ゼロ化、歌詞再レンダリング頻度を 10Hz → 約 0.2〜0.3Hz へ約 97% 削減、Android UI スレッド同期ブロック大幅削減）
- **副作用・注意点**: 一時停止中のシークバー操作・歌詞行タップ時はシーク直後に 1 回同期／楽観更新する処理が必須。`MiniPlayer.test.tsx`・`PlayerProgress.test.tsx`・`lyric.test.tsx` のモック更新が必要。

#### T1-9. [Media/Video] `OnRepeatPlayerItem` の `memo` 比較 `isPreloading` 欠落修正＆`useOnRepeatPlayer` のプレイヤー過剰生成・BG 音声リーク・200ms ポーリング撤廃

- **箇所**:
  - `components/onRepeat/player/OnRepeatPlayerItem.tsx:30-38, 204-209`
  - `hooks/audio/useOnRepeatPlayer.ts:36-128`
  - 裏付け: `node_modules/expo-video/build/VideoPlayer.js:33-40`, `android/.../VideoManager.kt:155-167`, `ios/VideoManager.swift:97-111`
- **現状の問題**:
  1. `OnRepeatPlayerItem` の `memo` 比較関数に `isPreloading` が欠落しており、プリロードが起動せず通過済みセルもソース解放されない。
  2. `useVideoPlayer(null, ...)` でもネイティブ `ExoPlayer`/`AVPlayer` が生成されるため、動画なし曲や非対象セルでも常時 2 個確保されている。
  3. `audioPlayer` は `VideoView` 未接続のため `VideoManager.kt` の自動 pause 対象外となり、**バックグラウンド遷移後も音声が鳴り続ける**。
  4. `duration` 待ちに 200ms `setInterval` ポーリングを使用（10 秒超過で永久再生不能）＋レンダー中 Ref 書換え＋全セルでの `usePlayControls` 生成。
- **改善案**: `memo` 比較に `isPreloading` を追加する。`isVisible || isPreloading` 時のみ再生子コンポーネント（動画はさらに `hasVideo` 時のみ）をマウントし `bufferOptions` を設定する。`AppState` 監視で非 `active` 時に `audioPlayer`/`videoPlayer` を明示 `pause()` する。200ms ポーリングを `sourceLoad` リスナーへ置換し、レンダー中 Ref 書換えを `useEffect` へ移動する。
- **期待効果**: **High**（ネイティブデコーダ・メモリ大幅削減、プリロード復旧、BG 音声リーク解消、ポーリング撤廃）
- **副作用・注意点**: `sourceLoad` 発火前ロード済み・エラー時（`statusChange`）ハンドリングが必須。前後 1 曲（`isPreloading`）のマウントを維持しないとスワイプ直後に黒画面が出る。関連テストの更新が必要。

#### T1-10. [Media/Video] `Player.tsx` `VideoBackground` の一時停止中・`OnRepeatPlayer` 被覆中のデコード＆画面常時点灯抑止

- **箇所**:
  - `components/player/Player.tsx:116-135, 325-328`
  - `components/player/PlayerContainer.tsx:76-103`
  - 裏付け: `node_modules/expo-video/build/VideoPlayer.types.d.ts:106`, `android/.../VideoManager.kt:170-177`
- **現状の問題**: `VideoBackground` が `isPlaying` と無関係に常時 `player.play()` ループし、`keepScreenOnWhilePlaying` が既定 `true` のため一時停止放置でも画面が消灯しない。さらに `OnRepeatPlayer` 表示中も背面の `<Player />` が残存して動画デコードを続け、Android ハードウェア `MediaCodec` スロット（同時 2〜4 枠）を圧迫する。
- **改善案**: `VideoBackground` に `isActive`（`isPlaying && !showOnRepeatPlayer && appState === "active"`）を渡して `play()`/`pause()` を連動させ、`keepScreenOnWhilePlaying = false` および `useCaching: true` / `bufferOptions` を設定する。`PlayerContainer` で `showOnRepeatPlayer` 表示中は背面動画・進捗ポーリングを抑止する。
- **期待効果**: **High**（一時停止・OnRepeat 表示中の GPU / `MediaCodec` 競合、バッテリー消費、画面常時点灯を解消）
- **副作用・注意点**: 一時停止時は背景動画が静止フレームになる。`useCaching: true` は iOS HLS 非対応（MP4 で有効、`setVideoCacheSizeAsync` 上限管理併用推奨）。

#### T1-11. [Data/Auth & Retry] `useUser()` 未ログイン常時発火・`AuthProvider` 二重 `setSession`/`INITIAL_SESSION` 無効化・最大 12 回リトライ嵐の解消

- **箇所**:
  - `hooks/data/useUser.ts:9-14`（呼出元: 常時マウントの `components/common/Header.tsx:16-17`）
  - `actions/user/getUser.ts:13-20`
  - `providers/AuthProvider.tsx:50-71`
  - `providers/QueryProvider.tsx:14-23`
  - `lib/utils/retry.ts:246`
- **現状の問題**:
  1. 未ログイン時も `Header` 経由で `useUser()` が毎回 `SESSION_REQUIRED` を throw し、TanStack Query デフォルト `retry: 3` で計 4 回（計 7 秒）無駄リトライする。
  2. ログイン起動時に `getSession()` と `onAuthStateChange(INITIAL_SESSION)` が別参照 `Session` を 2 回 `setSession`（`useAuth()` 全 14 消費元が二重再レンダリング）＋ `INITIAL_SESSION` でも無条件 `invalidateQueries([user])` で二重フェッチ。
  3. ネットワーク障害時、`withSupabaseRetry`（計 3 回）× TanStack Query（初回＋リトライ 3 回＝4 ラウンド）＝**最大 12 回の二重リトライ嵐**が発生する。
- **改善案**: `useUser()` で `useAuth()` の `userId` を参照し `enabled: !!userId` とする（`getUser(userId)` 化で内部 `getSession()` も削減）。`AuthProvider` で `access_token` / `user.id` 同一時は `setSession` を抑止し、`INITIAL_SESSION` の無効化をスキップする。`QueryProvider` の `retry` で `RETRY_EXHAUSTED` / `SESSION_REQUIRED` 等の再リトライを禁止（または `retry: false` で `withSupabaseRetry` に一元化）する。
- **期待効果**: **High**（未ログイン時の無駄エラー根絶、起動二重フェッチ＆14 箇所の余剰再レンダリング削減、障害時 12 回リトライ嵐防止）
- **副作用・注意点**: `useUser` 関連単体テストに `AuthProvider` モック追加（または未ラップ時フォールバック）が必要。ローカル SQLite クエリのエラー挙動も併せて確認すること。

#### T1-12. [Bundle/JS] `lucide-react-native` バレル import 解消（JS バンドルの 22.03% = 約 -1,185 KB / -1,496 mods）

- **箇所**: アプリ内 32 ファイルすべて（例: `app/(tabs)/_layout.tsx:4`, `app/(tabs)/index.tsx:5`, `components/item/SongItem.tsx:18` 等）
- **現状の問題**: アプリ全体で実際に使用する Lucide アイコンは **50 種のみ（ランタイム含む raw ESM `32,025 B` = 31.3 KB）** だが、Metro の Tree Shaking 既定無効により全 1,545 アイコン＋バレル（`1,214.7 KB` / `1,549 mods`）が丸ごと同梱・起動時同期評価されている。
- **改善案**: `babel.config.js` にエイリアス対応の軽量 import 書き換えプラグイン（`node_modules/lucide-react-native/dist/esm/lucide-react-native.js` の実マッピングに基づき `Home -> icons/house` 等を解決、テスト時は無効化可）または共通 `components/icons` 集約ラッパーを導入し、TypeScript 型補完を保ったまま個別アイコン import へ変換する。
- **期待効果**: **High**（縮小後 JS **約 -1,185 KB / -1,496 mods / -21.0%**、Hermes `.hbc` 換算で約 -1.7 MB 相当＋起動評価負荷大幅減）
- **副作用・注意点**: `Home -> house`, `Edit3 -> pen-line`, `PlusCircle -> circle-plus` 等のエイリアスが単純 kebab-case 変換と一致しないため、実マッピング準拠が必須。バージョンアップ時のパス互換と Jest モック動作の確認が必要。

#### T1-13. [Bundle/Startup] `metro.config.js` での `inlineRequires: true` 有効化

- **箇所**: `metro.config.js:1-8`（裏付け: `node_modules/@expo/metro-config/build/ExpoMetroConfig.js:356-361` 既定 `inlineRequires: false`）
- **現状の問題**: 起動直後に表示されない未訪問タブ、`AuthModal`（Google Sign-In）、`expo-video`、オフラインダウンロード関連を含む全 4,259 モジュールがコールドスタート時にトップレベル同期評価されている。
- **改善案**: `metro.config.js` に以下を追加する。
  ```js
  config.transformer.getTransformOptions = async () => ({
    transform: {
      experimentalImportSupport: true,
      inlineRequires: true,
    },
  });
  ```
- **期待効果**: **High**（コールドスタート TTI 短縮・初期ヒープメモリ削減）
- **副作用・注意点**: アプリ側のトップレベル副作用は `app/_layout.tsx:26, 36`（ルートエントリーのため即評価）と `components/player/lyric.tsx:28`（New Architecture では No-op）のみで安全だが、ネイティブ依存ライブラリや循環参照で初期化順変化が起き得るため、実機での起動・再生・ジェスチャー・バックグラウンド復帰のスモークテストが必須。

#### T1-14. [Bundle/UI/Compiler] React Compiler サイレント bailout 17 ファイル＋現行 ESLint エラー 1 ファイル（計 18 ファイル）の復旧＋`.eslintrc.js` ルール復帰

- **箇所**:
  - 高頻度 UI（9 ファイル）:
    - `components/item/SongItem.tsx:80, 84`（`SharedValue.value =` → 復旧後 102 memo slots 実測済）
    - `components/item/PlaylistItem.tsx:47, 62, 67`（JS スレッドの誤 `"worklet"` 除去含む → 50 memo slots 実測済）
    - `app/(tabs)/playlist/[playlistId].tsx:140-142, 255-257`（未ログイン時 `undefined === undefined` が `true` になり削除 UI が露出する実バグ併発）
    - `components/item/ItemOptionsModal.tsx:131`（デフォルト引数メンバー参照 → 89 memo slots 実測済）
    - `components/playlist/PlaylistOptionsSheet.tsx:53`（同上 → 66 memo slots 実測済）
    - `components/spotlights/SpotlightItem.tsx:51, 58`（`player.muted =` → 50 memo slots 実測済）
    - `components/spotlights/SpotlightList.tsx:24-38`（レンダー中 `ref.current` 参照）
    - `components/onRepeat/player/OnRepeatPlayerList.tsx:39-55`（同上）
    - `components/common/NetworkStatusBar.tsx:16-46`（マウント直後の `slideAnimRef.current` 差し替えによる初回アニメーション破損バグ併発）
  - 現行 ESLint エラー放置（1 ファイル）:
    - `hooks/audio/usePlayHistory.ts:19-27`（現行 `npx eslint` で `react-hooks/preserve-manual-memoization` エラー放置中 → 5 memo slots 実測済）
  - その他（8 ファイル）:
    - `hooks/audio/useOnRepeatPlayer.ts:72-80, 125-127`
    - `hooks/audio/useAudioPlayer.ts:55`
    - `hooks/audio/TrackPlayer/hooks.ts:204`
    - `components/player/NextSong.tsx:34`
    - `providers/QueryProvider.tsx:63`
    - `components/modal/AuthModal.tsx:60, 87, 104`
    - `hooks/common/useStorageInfo.ts:80, 84`
    - `hooks/downloads/useBulkDownload.ts:76, 130, 199`
  - ESLint 設定: `.eslintrc.js:31-33`（`react-hooks/refs`, `react-hooks/immutability`, `react-hooks/set-state-in-effect` が全面 `"off"`）
- **現状の問題**: 本番 `panicThreshold: 'NONE'` のため、サイレント bailout 17 アクティブファイル（33 件 `CompileError`）＋現行 ESLint エラー放置 1 ファイルの計 18 ファイルが自動メモ化をスキップまたはエラー放置されている（`.eslintrc.js` の 3 ルール有効化ドライランで 28 件検出）。
- **改善案**: Reanimated 4 の `sharedValue.set(...)` 化、デフォルト引数 `color?: string` ＋関数内 `??` 化、`isOwner` 事前算出、`NetworkStatusBar` の Reanimated 移行、外部ヘルパー分離（`expo-video` プロパティ変更・`try/finally`・`++queueUpdateGeneration`）、`usePlayHistory` の `userId` 抽出を実施した上で、`.eslintrc.js:31-33` を `warn` 以上へ段階復帰させる。
- **期待効果**: **High**（最頻描画カード群・詳細画面・シート・動画リストの自動メモ化完全復旧＋実バグ 2 件解消＋再発防止）
- **副作用・注意点**: `SharedValue.set()` の個別テストモック互換確認、および `SpotlightList` / `OnRepeatPlayerList` の `onViewableItemsChanged` 参照安定性維持（マウント後の参照変更禁止）が必須。

---

### Tier 2（高効果・中コスト：13 件 — 構造改善・帯域 / I/O / メモリ / リスト最適化）

#### T2-1. [Data/Sync] `useSyncBase` の死んだ `staleTime` 修正・`SyncProvider` 自動同期クールダウン導入・全件 `select("*")` 同期改善

- **箇所**:
  - `hooks/sync/useSyncBase.ts:62-75`
  - `providers/SyncProvider.tsx:165-225`
  - `hooks/sync/useSyncSongs.ts:19-26`
  - `hooks/sync/useSyncSpotlights.ts:17-24`
- **現状の問題**: TanStack Query の `refetch()` は `staleTime: 5分` を無視して毎回強制実行するため、`useSyncBase` の `staleTime` が機能していない。再起動やネットワーク瞬断復帰のたびに全 6 系統（全曲 `lyrics` 含む `select("*")`、LIMIT なし＝PostgREST 1,000 行上限超過時欠落リスクあり）がフル同期される。
- **改善案**: 即効策として自動同期のみ MMKV `lastSyncTime` で 3〜5 分クールダウンを判定する（手動 `triggerSync()` は強制実行を維持）。中長期では `.range()` ページネーション＋`updated_at` 増分同期＋`lyrics` 分離を検討する。
- **期待効果**: **High**（ネットワーク通信量・Supabase リクエスト・バッテリー・同期 CPU/DB 負荷の大幅削減）
- **副作用・注意点**: 別端末変更直後の再起動時はクールダウン経過または手動 Sync まで反映が遅延するため、手動 Sync のバイパス維持が必須。

#### T2-2. [Data/SQLite] `hooks/sync/*` の無チャンク一括 Upsert / `notInArray` 解消

- **箇所**:
  - `hooks/sync/useSyncSongs.ts:37-58`
  - `hooks/sync/useSyncPlaylists.ts:45-114`
  - `hooks/sync/useSyncLikedSongs.ts:43-69`
  - `hooks/sync/useSyncSpotlights.ts:33-61`
  - 参考（既存チャンク実装）: `actions/download/getSongPathsBatch.ts:13`, `actions/download/clearLocalPaths.ts:6`
- **現状の問題**: Drizzle `expo-sqlite` は完全同期実行のため全曲一括 Upsert が JS スレッドを長時間ブロックする。さらに `songs`（16 カラム）は約 2,048 曲（32,768 変数）で SQLite `SQLITE_MAX_VARIABLE_NUMBER` (32,766) を超過してクラッシュする。
- **改善案**: バッチ書き込みを 50〜200 件単位へチャンク分割し、`notInArray` を「既存 ID 取得 → JS 側差分算出 → 削除対象のみ `inArray` チャンク削除」へ変更する（大量件数時は `expoDb.withExclusiveTransactionAsync` + `runAsync` も併用検討）。
- **期待効果**: **High**（同期中の UI カクつき解消＋データ増加時のクラッシュ防止）
- **副作用・注意点**: `notInArray` を単純チャンク分割すると誤削除が発生するため、**必ず差分 ID 算出＋`inArray` 削除**にすること。

#### T2-3. [Media/Playback] `useActiveTrackSync` + `useOnPlay` のデバウンス不在と 7 系統キャッシュ無効化ストーム解消

- **箇所**:
  - `hooks/audio/useActiveTrackSync.ts:38-62`
  - `hooks/audio/useOnPlay.ts:8-16, 30-56`
- **現状の問題**: 連続スキップのたびに即座に Supabase 2〜3 本（`increment_song_play_count`, `play_history`, `OnRepeat` 経由の `get_top_songs`）＋7 系統（`songs`, `song`, `songsByGenre`, `playlistSongs`, `trendsSongs`, `topPlayedSongs`, `getRecommendations`）の `invalidateQueries` が発火し、裏タブの全画面が一斉再クエリ＆連鎖再レンダリングされる。
- **改善案**: トラック切替から 3〜5 秒再生継続後に `onPlay(song.id)` を実行するタイマー制御へ変更（早期スキップは `clearTimeout` でキャンセル）。`useOnPlay` は該当曲の `setQueriesData` パッチまたは単曲キー無効化へ絞り、`topPlayedSongs` は `refetchType: "none"` で stale 化に留める。
- **期待効果**: **High**（連続スキップ時の通信・SQLite 再クエリ・裏画面連鎖再レンダリングを一挙削減）
- **副作用・注意点**: 3〜5 秒未満のスキップは再生履歴に記録されなくなる（一般的な音楽ストリーミング仕様）。`useActiveTrackSync.test.ts`・`useOnPlay.test.ts` のアサーション更新が必要。

#### T2-4. [Media/TrackPlayer] `convertToTracks` 2N 回 I/O 廃止＋`MediaItem.extras` 肥大＆同期ブロック `getQueue()` 排除

- **箇所**:
  - `hooks/audio/TrackPlayer/utils.ts:51-71, 86, 119-127`
  - `hooks/audio/TrackPlayer/hooks.ts:18-24, 209-231`
  - `hooks/audio/TrackPlayer/useQueueStore.ts:12-49`
  - `components/player/NextSong.tsx:30-86`
  - 裏付け: `node_modules/@rntp/player/android/.../TrackPlayerModule.kt` の `getQueue()` / `getActiveMediaItemIndex()`（sync getter）
- **現状の問題**:
  1. 再生開始前にキュー全曲の音声・画像へ最大 2N 回（DL 200 曲で 400 回）の `FileSystem.getInfoAsync` を実行し、欠損時は同期 `deleteSong` まで挟む。
  2. `extras: { originalSong: song }`（長文 `lyrics` 含む）を Android Binder IPC へ転送しており 1MB 制限（`TransactionTooLargeException`）リスクがある。
  3. `TrackPlayer.getQueue()` は同期ブロック呼び出しなのに、`NextSong.tsx:38, 85` が `activeTrack` 参照変化（フォアグラウンド復帰等）ごとに全キューシリアライズを実行し、`hooks.ts:20` も `.length` 取得だけのために呼んでいる。
- **改善案**: `readDirectoryAsync` 2 回で既存ファイル `Set` を構築して O(1) 照合し、欠損は `clearLocalPaths` で非同期一括修復する。`useQueueStore` に JS 側 `songMap` を保持してネイティブ `extras.originalSong` を廃止し、`NextSong` の依存を `activeTrack?.mediaId` へ絞って JS ストア参照へ移行する（参照ゼロの write-only `currentQueue` も整理）。
- **期待効果**: **High**（大量 DL プレイリストの再生開始遅延を O(N) → O(1) 短縮、Binder クラッシュ回避、同期ブロック排除）
- **副作用・注意点**: アプリ再起動後のネイティブ復元時は JS 側 `songMap` が空になるため、未ヒット時に SQLite から補完するフォールバックが必須。関連テストの更新が必要。

#### T2-5. [Media/Downloads] `OfflineStorageService` & `useBulkDownload` のキャンセル実中断・アトミック書込・並列化・孤立ファイル GC・状態統合

- **箇所**:
  - `services/OfflineStorageService.ts:54-75, 176-215, 360-428`
  - `hooks/downloads/useBulkDownload.ts:42-249`
  - 呼出元参考: `components/playlist/PlaylistOptionsMenu.tsx:55`
- **現状の問題**:
  1. `downloadAsync` がキャンセル不可のため離脱後も転送が継続し、`cancel()` 直後は `isRunningRef` 残存により再開始が黙殺される。
  2. 最終パス直書きのため途中クラッシュ時の不完全ファイルが次回「DL 済み」と誤確定される。
  3. 完全直列 DL・N+1 直列削除・`downloadStatus` 無効化漏れに加え、`PlaylistOptionsMenu` が常駐マウント時に `useBulkDownload` の DB クエリを実行しローカル state が他画面と分断されている。
  4. `documentDirectory/downloads/` 内の SQLite 外孤立ファイルが永久蓄積し、`clearAllDownloads` でも消えない。
- **改善案**: `.tmp` へダウンロード → サイズ検証 → `moveAsync` でアトミック確定する。`createDownloadResumable`（または SDK 57 `File.createDownloadTask` + `signal`）で実中断＆`.tmp` 削除を行う。ディレクトリ確認メモ化・同時 2〜3 曲並列ワーカープール・一括削除の `getSongPathsBatch` + `clearLocalPaths` 化・`downloadStatus` 無効化を実施する。`clearAllDownloads` の実ディレクトリ清掃＋孤立ファイル GC を導入し、`useBulkDownload` の状態判定を `useDownloadedSongs` キャッシュからの `Set` 派生へ統合する。
- **期待効果**: **High**（一括 DL / 削除の高速化、キャンセル時リーク・破損誤確定・孤立ファイル蓄積の解消、DL 状態 UI の一貫性向上）
- **副作用・注意点**: 並列 DL は 2〜3 件上限とし、空き容量チェック競合および `inFlightDownloads` 中ファイルの GC 誤削除を必ず防ぐこと。関連テストモックの更新が必要。

#### T2-6. [Data/Network] `addPlaylistSong` 最大 5 往復直列ウォーターフォール＋検索/ジャンル/公開プレイリストの `select("*")`・`LIMIT` 欠如改善

- **箇所**:
  - `actions/playlist/addPlaylistSong.ts:41-74`
  - `actions/playlist/updatePlaylistImage.ts:30-54`
  - `actions/playlist/getPublicPlaylistById.ts:18-43`
  - `actions/song/toggleLike.ts:54, 83`
  - `actions/song/getSongsByTitle.ts:22-27`, `actions/song/getSongsByGenre.ts:47-58`, `actions/playlist/getPlaylistsByTitle.ts:22-28`
- **現状の問題**: `addPlaylistSong` が所有権確認 → INSERT → `getSongById(SELECT *)` → `SELECT image_path` → `UPDATE image_path` の最大 5 回直列 RTT を発生させている。`getPublicPlaylistById` は 2 往復直列＋`songs(*)`、`toggleLike` はベストエフォート RPC を直列待機。検索・ジャンル・公開一覧も `select("*")` かつ `LIMIT` なし。
- **改善案**: `addPlaylistSong` は往復 1 で `id, image_path` を取得し設定済みなら 3〜5 往復目を全面スキップ（未設定時はローカル SQLite の画像パスを優先参照＋`.is("image_path", null)` 条件付き UPDATE 1 往復に統合）。`getPublicPlaylistById` の並列化、`toggleLike` RPC とローカル更新の並列化、一覧クエリからの `lyrics` 除外＋`.limit(50)` 付与を実施する（`getSongsByGenre` の SQLite ローカルファースト化も有力）。
- **期待効果**: **High**（プレイリスト追加 RTT 最大 60% 削減、検索・ジャンル・公開プレイリストの通信量・レイテンシ削減）
- **副作用・注意点**: 一覧から `lyrics` を除外する場合は、**T2-7 の `Player.tsx` 単曲遅延取得と必ずセットで実施すること。**

#### T2-7. [Data/SQLite] SQLite 一覧取得からの `lyrics` 除外＋不足インデックス 3 本＋PRAGMA 最適化＆孤立 `playlist_songs` 削除

- **箇所**:
  - 一覧取得 6 箇所: `hooks/data/useGetLocalSongs.ts:16-19`, `useGetLikedSongs.ts:29-36`, `useGetPlaylistSongs.ts:29-36`, `useGetLocalTrendSongs.ts:38-42`, `useGetLocalRecommendations.ts:40-43`, `actions/download/getDownloadedSongs.ts:12-15`
  - 歌詞参照先: `components/player/Player.tsx:365`
  - スキーマ・DB 初期化・同期: `lib/db/schema.ts:14-64, 106-122`, `lib/db/client.ts:9-10`, `hooks/sync/useSyncPlaylists.ts:38, 107-113`
- **現状の問題**: `.lyrics` 参照は `song/[songId].tsx:224-226` と `Player.tsx:365` のみだが全一覧クエリで全曲分の `lyrics` を同期読取している。`playlists(user_id)`・`spotlights(created_at)`・`songs(song_path)` 部分インデックスが無くフルスキャンが発生。`synchronous`（既定 `FULL`）・`cache_size`・`busy_timeout` が未設定。削除済みプレイリスト配下の `playlist_songs` が孤立残存する。
- **改善案**: 一覧用軽量カラム定義（`lyrics` 除外）を共通化し、`Player.tsx` の歌詞は `useGetLocalSongById(currentSong?.id)` 等で再生中の 1 曲のみ遅延取得する。Drizzle マイグレーションで 3 インデックス（`playlists_user_id_idx`, `spotlights_created_at_idx`, 部分インデックス `songs_downloaded_idx WHERE song_path IS NOT NULL`）を追加する。`lib/db/client.ts` に `PRAGMA synchronous = NORMAL; PRAGMA cache_size = -8000; PRAGMA busy_timeout = 5000;` を設定する（※`temp_store = MEMORY` は Android 既定適用済みのため iOS 向け明示のみ）。`useSyncPlaylists` で削除対象プレイリスト配下の `playlist_songs` を明示削除する。
- **期待効果**: **Medium〜High**（SQLite 読取・書込・同期ブロック・JS ヒープ削減、`SQLITE_BUSY`・孤立ゴミ蓄積防止）
- **副作用・注意点**: **`PRAGMA foreign_keys = ON` の単独有効化は禁止**（`SyncProvider.tsx:180` が `syncSongs`/`syncLiked`/`syncPlaylists` を並列実行しているため外部キー違反で同期が失敗する）。一覧 `lyrics` 除外は `Player.tsx` 遅延取得とセット必須。

#### T2-8. [UI/Navigation] `<Tabs>` の `freezeOnBlur: true` 導入＋`SongDetailScreen` 再生ボタン分離＆`useIsFocused()` 連携

- **箇所**:
  - `app/(tabs)/_layout.tsx:22-41, 138-153`
  - `app/(tabs)/song/[songId].tsx:59-60, 224-230`
  - `app/(tabs)/spotlights.tsx:28-36`
- **現状の問題**: `freezeOnBlur` 未設定（既定 `false`）により詳細 4 画面を含む最大 8 画面が常駐し裏で再レンダリングされ続ける。`song/[songId].tsx` も `useIsPlaying()` 購読により再生・停止ごとに画面全体が裏で再描画される。
- **改善案**: `song/[songId].tsx` に `useIsFocused()` を導入して `isCurrentTrack={isFocused && isCurrentSong}` とし、再生ボタンを小コンポーネントへ分離する。その上で `<Tabs screenOptions={{ freezeOnBlur: true }}>` を導入する。
- **期待効果**: **High**（非アクティブ画面の常駐再レンダリング・裏稼働を根本停止）
- **副作用・注意点**: **必須前提**: `app/(tabs)/spotlights.tsx:28-36` が `useEffect(..., [isFocused])` の `else` でヘッダー・ミニプレイヤーを復帰させているため、そのまま `freezeOnBlur: true` にすると離脱時に画面がフリーズしてヘッダー・ミニプレイヤーが復帰しないリスクがある。**必ず先に `spotlights.tsx` を `useFocusEffect` へ統一（または `spotlights` のみ `freezeOnBlur: false`）すること。**

#### T2-9. [UI/List & Image] `PlaylistItem` 二重フェード＆空画像不可視バグ修正・`ListItem` シート親ホイスト・`expo-image` 最適化＆外部プレースホルダ排除

- **箇所**:
  - `components/item/PlaylistItem.tsx:29-50, 90-97`
  - `components/item/ListItem.tsx:44-48, 138-142`
  - `components/board/HeroBoard.tsx:140-147`, `app/(tabs)/playlist/[playlistId].tsx:165-170`, `app/(tabs)/song/[songId].tsx:99-103`, `components/item/ItemOptionsModal.tsx:186-190`, `components/playlist/PlaylistOptionsSheet.tsx:126-130`, `components/common/Header.tsx:44-48`
  - `app/(tabs)/account.tsx:35, 103-110`
- **現状の問題**:
  1. `PlaylistItem` が `opacity = 0` → `onLoad` → `setState` → `withTiming` の二重フェード＋全セル `useWindowDimensions` 購読になっており、**画像空・読込失敗時はタイトル含めカード全体が永久不可視**になるバグが併発。
  2. `ListItem` が全行に `ItemOptionsMenu` を内包（`SongItem` のような親ホイスト未適用）。
  3. `HeroBoard`・`PlaylistDetail`・`SongDetail` 等の `expo-image` で `recyclingKey` / `cachePolicy="memory-disk"` / `priority="high"` が欠落。
  4. `account.tsx` がアバター未設定時に外部 `https://via.placeholder.com/150` をリクエストしている。
- **改善案**: `PlaylistItem` の `isImageLoaded`/`opacity` を廃止してネイティブ `transition` に一本化し、カード寸法は親から props で渡す。`ListItem` に `onOpenMenu` を追加し、`SearchScreen` / `GenreSongsScreen` / `PlaylistDetailScreen` へ `ItemOptionsSheet` を 1 つずつホイストする（未指定時は後方互換フォールバック）。各 `expo-image` に `recyclingKey`・`cachePolicy="memory-disk"`・ヒーロー `priority="high"` を補完し、`account.tsx` はローカルのイニシャル View へ置換する。
- **期待効果**: **Medium〜High**（空画像不可視バグ修正、長いリストのセル軽量化、画面遷移・スワイプ時の画像チラつき・再デコード・外部失敗通信の排除）
- **副作用・注意点**: `PlaylistItem.test.tsx`・`ListItem.test.tsx`・`account.test.tsx` の検証更新が必要。

#### T2-10. [UI/Animation] `SkeletonBox` の独立無限 Reanimated アニメーション（最大 30 本）を親 1 本へ集約＋`cancelAnimation`

- **箇所**: `components/common/SkeletonBox.tsx:28-46`（利用箇所: `HomeSkeleton` 16 個、`GridSkeleton` 20 個、`SongDetailSkeleton` 22 個、`PlaylistDetailSkeleton` 28 個、`ListSkeleton` 最大 30 個）
- **現状の問題**: ローディング表示中、全ボックスが独立した `useSharedValue` + `withRepeat` + `useAnimatedStyle` を同時稼働させ、`cancelAnimation` クリーンアップも欠落している。
- **改善案**: 親スケルトン単位で単一の `shimmer` SharedValue を Context 共有（または親の単一 `Animated.View` で opacity 脈動させて子は静的 `View` 化）し、`useEffect` cleanup で `cancelAnimation(shimmer)` を実行する。
- **期待効果**: **Medium**（ローディング中の UI スレッド負荷を 1/20〜1/30 に削減）
- **副作用・注意点**: 単体で `SkeletonBox` を使う箇所（テスト含む）のために Context 未提供時のフォールバックを維持すること。

#### T2-11. [Media/Video & Audio] `SpotlightList` のバッファ制限・キャッシュ・音声衝突解消・`visibleIndex` リセット＋`@rntp/player` ネイティブキャッシュ＆次曲先読み

- **箇所**:
  - `components/spotlights/SpotlightList.tsx:22, 55, 70`
  - `components/spotlights/SpotlightItem.tsx:36-58`
  - `hooks/audio/useSpotlightPlayer.ts:21-36`
  - `app/(tabs)/spotlights.tsx:28-36`
  - `services/PlayerService.ts:48-55`
- **現状の問題**:
  1. `SpotlightList` が `drawDistance={height}` で約 3 本＋リサイクルプール分を Android 既定 20 秒バッファ・`useCaching: false` で同時準備。タブフォーカス時に `TrackPlayer.pause()` を呼ばずメイン音楽と音声衝突。離脱アンマウント時に `visibleIndex` をリセットせず再訪問時不整合。
  2. `PlayerService` の `TrackPlayer.setupPlayer` に `cache` / `preloading` が未設定のため、未ダウンロード曲のリピート・スキップバックのたびに全バイト再ダウンロード＆次曲遷移待ちが発生。
- **改善案**: `SpotlightItem` に `{ uri: item.video_path, useCaching: true }` + `bufferOptions: { preferredForwardBufferDuration: 6, minBufferForPlayback: 1.5 }` を設定し、`|index - visibleIndex| <= 1` 範囲外は動画マウント／ソースを抑止する。`spotlights.tsx` フォーカス時に `TrackPlayer.pause()`、離脱時に `setVisibleIndex(0)` を実行する。`PlayerService.ts:48-55` に `cache: { maxSizeBytes: 150 * 1024 * 1024, preloading: { window: 1 } }` を追加し、アカウント画面のキャッシュクリアに `TrackPlayer.clearCache()` を連携する。
- **期待効果**: **Medium〜High**（Spotlights のメモリ・通信・音声衝突解消＋メイン音楽リピート通信ゼロ化＆次曲遷移高速化）
- **副作用・注意点**: 音声・動画 URL が短命の署名付き URL だとキャッシュミスするため URL 形式を確認すること（Supabase 公開 URL なら有効）。`useCaching: true` は `setVideoCacheSizeAsync` で上限管理を併設推奨。`PlayerService.test.ts` の引数検証更新が必要。

#### T2-12. [Bundle/Assets & JS] 未使用 `MaterialSymbols_400Regular.ttf`（-967 KB）除外＋残存 `Ionicons` 13 ファイル Lucide 統一（-390 KB）＋`date-fns` 排除（-162.5 KB）

- **箇所**:
  - `metro.config.js`（依存トレース: `expo-router/build/layouts/withLayoutContext.js:8` → `NativeTabTrigger` → `expo-symbols` → `MaterialSymbols_400Regular.ttf`）
  - `@expo/vector-icons/Ionicons` 残存 13 ファイル（Phase B 削除候補 2 件除く）+ `package.json:34`:
    `app/(tabs)/playlist/[playlistId].tsx:13`, `components/board/TrendBoard.tsx:12`, `components/common/ConfirmModal.tsx:11`, `components/common/CustomToast.tsx:5`, `components/common/Error.tsx:3`, `components/common/LikeButton.tsx:4`, `components/common/NetworkStatusBar.tsx:3`, `components/common/SettingItem.tsx:10`, `components/download/BulkDownloadModal.tsx:10`, `components/item/ListItem.tsx:4`, `components/item/SongItem.tsx:19`, `components/onRepeat/player/OnRepeatPlayer.tsx:3`, `components/search/SearchHistory.tsx:9`
  - `lib/utils/trendFilter.ts:1` + `package.json:50`
- **現状の問題**:
  1. `expo-router` 内部 CJS 参照により未使用の `MaterialSymbols_400Regular.ttf`（**966,544 B**、最大単一アセット）が強制同梱されており、実験的 Tree Shaking でも除外されない。
  2. Phase A 後に残る 13 ファイルのためだけに `Ionicons.ttf`（**390 KB**）＋ `@expo/vector-icons` が常駐している。
  3. `trendFilter.ts:1` だけのバレル import（3 関数のみ使用）で `date-fns` が **304 mods / 162.5 KB** を占有している。
- **改善案**: `metro.config.js` の `resolver.resolveRequest` で `@expo-google-fonts/material-symbols/400Regular` を軽量スタブへリダイレクトする。T1-12 と併せて残存 13 ファイルを Lucide へ統一し、`@expo/vector-icons` を `package.json`・`jest.setup.js` から削除する。`trendFilter.ts` を月末丸め準拠の ~15 行純粋 TS へ置換し `date-fns` を削除する（最小変更なら `date-fns/subMonths` 等のサブパス import）。
- **期待効果**: **High**（合計 **アセット -1.36 MB** ＋ **JS -169 KB / -314 mods** ＋ 依存 2 パッケージ削減）
- **副作用・注意点**: `MaterialSymbols` スタブは Expo SDK 更新時のパス確認＆将来 `NativeTabs`/`expo-symbols` 利用時の解除が必要。`ConfirmModal` / `SettingItem` の `icon` prop 型変更・テスト更新、`trendFilter.ts` の月末・うるう年境界テスト追加が必要。

#### T2-13. [Data/Local-First & Cache Keys] `usePlaylistStatus` の SQLite ローカルファースト化＋`useLikeMutation` / `useSyncLikedSongs` キー整合修正

- **箇所**:
  - `hooks/data/usePlaylistStatus.ts:27-41`, `actions/playlist/getSongPlaylistStatus.ts:18-28`, `components/playlist/AddPlaylistModal.tsx:55-64, 118-120`
  - `hooks/mutations/useLikeMutation.ts:54-59`, `hooks/sync/useSyncLikedSongs.ts:74`, `hooks/data/useLikeStatus.ts:21`
- **現状の問題**:
  1. `getSongPlaylistStatus` が SQLite 同期済みデータではなく毎回 Supabase へ問い合わせており、`AddPlaylistModal` もマウント時・追加後に手動 `fetchAddedStatus()` で二重フェッチしている。
  2. `useLikeMutation` がプレフィックス `[CACHED_QUERIES.likedSongs]` を無効化してマウント中の全曲 `useLikeStatus` を連鎖再実行する一方、`useSyncLikedSongs` は `[CACHED_QUERIES.likedSongs, userId]` のみ無効化するため第 2 要素が `"status"` の `useLikeStatus` にマッチせず、同期後も最大 10 分古い状態が残る。
- **改善案**: `getSongPlaylistStatus` を SQLite の `playlistSongs` + `playlists` JOIN 参照（`networkMode: "always"`）へローカルファースト化し、`useSyncPlaylists` の無効化先へ `playlistStatus` を追加、`AddPlaylistModal` の重複 `fetchAddedStatus()` 削除、`data.includes` を `Set` 化する。いいね関連キーを `queryKeys.ts` で `[likedSongs, userId]` / `[likedSongs, userId, "status", songId]` に統一し、`useLikeMutation` はリストのみ `exact: true` 無効化、`useSyncLikedSongs` はユーザー配下一括無効化へ整理する。
- **期待効果**: **Medium**（モーダル即時表示・重複通信排除・オフライン整合改善・いいね連鎖再クエリ防止＋同期不整合バグ修正）
- **副作用・注意点**: いいねキー階層変更時は `AuthProvider`（`USER_QUERY_KEYS`）および関連テストを一括更新すること。

---

### Tier 3（中長期・段階導入・クリーンアップ：5 件）

#### T3-1. [Bundle/Build] 実験的 Metro Tree Shaking (`EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH=1` + `EXPO_UNSTABLE_TREE_SHAKING=1`) の段階検証

- **箇所**: `eas.json`（ビルドプロファイル `env` 設定）
- **現状の問題・実測**: 通常ビルド（`5,646,463 B` / `4,259 mods` / `75.6s`）に対し、単独有効化で **`3,882,385 B` / `2,322 mods`（-1,722.7 KB / -31.2% / -1,937 mods）** へ削減（ビルド時間 `106.8s` / +41%）。T1-12（Lucide）＋ T2-12（`date-fns`）適用後も `drizzle-orm` / `@supabase/*` / `@expo/ui` 等で追加 **約 -375 KB** の削減余地がある。
- **改善案**: T1-12・T2-12 完了後に `eas.json` の `preview` プロファイルで実験導入し、全機能実機回帰検証後に `production` へ展開する。
- **期待効果**: **Medium〜High**（追加 JS バンドル削減）
- **副作用・注意点**: `UNSTABLE` フラグのため、`sideEffects` 宣言不備の依存や動的 `require` によるランタイム不具合がないか実機での全機能回帰検証が必須。

#### T3-2. [Data/Background] `supabase.auth` の `AppState` 連動 `startAutoRefresh()` / `stopAutoRefresh()`

- **箇所**: `lib/supabase.ts:7-14`, `providers/AuthProvider.tsx`（裏付け: `node_modules/@supabase/auth-js/dist/module/GoTrueClient.js:2258-2266`）
- **現状の問題**: 非ブラウザ環境では `visibilitychange` が無いため、`autoRefreshToken: true` によりバックグラウンド時も 30 秒周期タイマーが常時稼働し続ける。
- **改善案**: `AuthProvider` の `AppState.addEventListener("change", ...)` で `active` 時に `supabase.auth.startAutoRefresh()`、非 `active` 時に `supabase.auth.stopAutoRefresh()` を呼ぶ（Supabase 公式 React Native 推奨パターン）。
- **期待効果**: **Medium**（バックグラウンド時のバッテリー消費・定期 JS 起床・不要通信削減）
- **副作用・注意点**: 1 時間超の連続バックグラウンド音楽再生中の `recordPlay` / `incrementPlayCount` 等はトークン期限切れで失敗し得る（ベストエフォート設計とのトレードオフを要件確認の上で導入判断すること）。

#### T3-3. [UI/Modals] 非表示モーダル・`BottomSheet` の遅延マウント化

- **箇所**:
  - `components/common/BottomSheet.tsx:223-244`
  - `components/playlist/PlaylistOptionsMenu.tsx:192-230`（4 モーダル常駐）
  - `components/playlist/CreatePlaylist.tsx:109-174`
  - `components/download/BulkDownloadButton.tsx:182-190`
- **現状の問題**: `visible={false}` でも `BottomSheetSheet`・Reanimated SharedValue×2・`TextInput autoFocus` を含む 4 モーダルが初回から常時マウントされている。
- **改善案**: `ConfirmModal.tsx:64` や `AddPlaylist.tsx:96` と同様に `visible` が `true` になるまで中身を遅延マウントし、アニメーション付き `BottomSheet` は閉じアニメーション完了後にアンマウントする。
- **期待効果**: **Low〜Medium**（`PlaylistDetailScreen`・`LibraryScreen` の初回マウント軽量化、隠し `autoFocus` による意図しないフォーカス挙動リスク排除）
- **副作用・注意点**: 閉じアニメーション消失を防ぐため完了コールバック後にアンマウントする制御が必要。非表示状態で `testID` を検索する既存テストの有無も確認すること。

#### T3-4. [Data/Bug & Cleanup] 軽量バグ修正・キャッシュキー・デッドコード整理（4 点）

- **箇所**:
  1. `hooks/sync/useSyncTrendSongs.ts:18-29`（裏付け: `PostgrestTransformBuilder.ts:124-137`）
  2. `hooks/data/useGetPublicPlaylists.ts:12`, `app/(tabs)/playlist/[playlistId].tsx:83`, `hooks/mutations/useMutatePlaylist.ts:144-146, 214-216`
  3. `hooks/common/useStorageInfo.ts:110-112`
  4. `lib/storage/query-persistence-manager.ts`（137 行）
- **現状の問題**:
  1. `useSyncTrendSongs` が `runQuery` 外側生成の `query` へコールバック内で `.order(...)` を呼んでおり、リトライ毎に `order=count.desc,count.desc` と破損する。
  2. `useGetPublicPlaylists` の `queryKey` に `limit` が無く `[playlistId].tsx:83` とプレフィックス衝突する上、`useMutatePlaylist` が非公開プレイリストの `rename` / `remove` でも公開一覧を無条件無効化し Supabase 再フェッチを誘発する。
  3. `useStorageInfo.clearQueryCache` が `queryClient.clear()` のみで 1 秒スロットル窓内の即時永続キー削除を行っていない。
  4. `lib/storage/query-persistence-manager.ts` はアプリ本体から参照 0 件（テストのみ参照）のデッドコード。
- **改善案**:
  1. `supabase.from(...)` から `.limit(10)` までを `runQuery` コールバック内で毎回生成する。
  2. 公開一覧キーを `[CACHED_QUERIES.getPublicPlaylists, "list", limit]`、詳細キーを `["detail", playlistId]` に分離し、`rename` / `remove` は公開対象のみ公開一覧を無効化する。
  3. `clearQueryCache` に `mmkvPersister.removeClient()` を併記する。
  4. `query-persistence-manager.ts` と対応テストを削除する。
- **期待効果**: **Low〜Medium**（リトライ破損バグ修正、不要 Supabase 再フェッチ排除、キャッシュクリア即時反映、デッドコード削減）
- **副作用・注意点**: `CACHED_QUERIES.getPublicPlaylists` 参照箇所および関連テストのキー整合を確認すること。

#### T3-5. [Bundle/Deps & Config & Assets] Phase B 漏れ依存・設定整理＆ジャンル画像 WebP 追加チューニング

- **箇所**:
  1. `package.json:39, 40, 49, 7, 87`（テスト参照: `jest.setup.js:253`, `__tests__/app/spotlights.test.tsx:37`）
  2. `babel.config.js:5`
  3. `metro.config.js:6`
  4. `app.json:44`
  5. `assets/images/*.jpg`（ジャンル画像 8 枚）
- **現状の問題**:
  1. `@react-navigation/bottom-tabs`（参照 0）・`@react-navigation/native`（テスト 2 箇所のみ）・`babel-preset-expo` の `dependencies` 誤配置・不在の `reset-project` スクリプト・`@testing-library/react` / `@testing-library/dom` が残存。
  2. `babel.config.js:5` の `unstable_transformImportMeta` は SDK 57 で廃止済み（デフォルト `true`）。
  3. `metro.config.js:6` で `sourceExts` に既定済みの `"mjs"`, `"cjs"` を重複追加。
  4. `expo-sqlite` の未使用 FTS4/FTS5 がデフォルト有効。
  5. ジャンル画像 8 枚（計 `1,061,604 B` / 全枚 1408×768 px）は実描画サイズ（~996×810 px @3x）に対して過剰解像度。
- **改善案**:
  1. 未使用依存整理（`@react-navigation/native` はテスト 2 箇所を `expo-router/react-navigation` へ置換後削除、`babel-preset-expo` は `devDependencies` 移動、RN v13 標準 `renderHook` へ統一）。
  2. `presets: ["babel-preset-expo"]` へ簡素化。
  3. `sourceExts` は `"sql"` のみ追加し、`blockList` に `__tests__` / `__mocks__` / `docs` / `local_build` を追加。
  4. `app.json:44` を `["expo-sqlite", { "enableFTS": false }]` へ変更（Phase B の Prebuild 時に統合）。
  5. （任意）ジャンル画像 8 枚を 960×524 px 程度の WebP へ変換（`expo-image` 描画のため Phase B の RN `webpEnabled: false` とも両立）。
- **期待効果**: **Low〜Medium**（依存・設定健全化、SQLite バイナリ軽量化、ジャンル画像 WebP 化でさらに **約 -500〜650 KB** ＆デコード時メモリ半減 4.1 MB → 1.9 MB/枚）
- **副作用・注意点**: `enableFTS: false` は将来 FTS 検索を導入する際に再有効化が必要。テスト 2 箇所差し替え時は全 Jest テスト通過を確認すること。

---

## 除外・確認済み項目（重複・誤検知・見送り）

### 1. Phase A 完了済み／Phase B (`docs/phase-b-optimization-plan.md`) 計画済みとの重複（4 件）

- `RootLayout` の Google Fonts 非同期読み込み待ちそのもの（Phase B Step 3 の `expo-font` Config Plugin ネイティブ埋め込みと重複。非フォントの起動ブロックのみ T1-3 で採用）
- `assets/images/adaptive-icon.png`（17.5 KB）の未使用／差替確認（Phase B 補足確認項目と重複）
- `GenreCard.tsx` / `DownloadButton.tsx` / `DeletePlaylistSongsBtn.tsx` 関連（Phase B Step 3 記載済み）
- `babel-plugin-react-compiler` / `react-compiler-runtime` 旧ベータ重複依存（Phase B Step 1-2 記載済み）

### 2. 実コード・ネイティブ実装・ビルド実測による誤検知除外（問題なし確認済み 12 件）

- **Android SQLite の `PRAGMA temp_store = MEMORY` 欠如**: `node_modules/expo-sqlite/android/build.gradle:26` で `-DSQLITE_TEMP_STORE=2` が既定ビルド済み（同項目の `synchronous = NORMAL` 等のみ T2-7 で採用）
- **`babel.config.js` の `transform-remove-console` 未適用懸念**: 本番 JS バンドル実測で `console.log`/`info`/`debug` は **0 件**（`warn`/`error` は 45 件維持）
- **`expo-dev-client` / `expo-dev-launcher` 本番混入懸念**: 本番 JS **0 mods**、Android リリースビルド時は自動で無効化ソースへ切替確認済み
- **`FlashList` の `removeClippedSubviews={true}`**: FlashList v2 `RecyclerView.js:356` で `false` 強制上書きのため実害ゼロ（任意で死んだ prop の掃除可）
- **`SongItem` / `ListItem` 内の `useRouter()`**: 静的ルーター参照返却のみでナビゲーション変化による再レンダリング誘発なし
- **`expo-image` の `allowDownscaling`**: 既定値 `true` 確認済み
- **`ItemOptionsSheet` 配下の `useLikeStatus` / `useDownloadStatus` N+1 懸念**: `if (!song) return null;` の遅延マウントにより非発生
- **`lib/supabase.ts` の `detectSessionInUrl: true`**: `isBrowser()` ガードによりネイティブ環境では無害
- **`PlayerService.ts:66` の `handling: "hybrid"`**: `perCommandHandling` 未指定時はネイティブ処理のみ・JS イベント非発火を確認済み
- **Zustand セレクタなし購読 / `useShallow` なしオブジェクト返却**: 全ソース探索の結果 **0 件**
- **`VideoView` 接続済み `expo-video` のバックグラウンド停止漏れ**: `VideoManager.kt` / `VideoManager.swift` で自動 pause 済み（未接続 `audioPlayer` のみ T1-9 で採用）
- **`android.enableBundleCompression = false`**: RN 0.76+ / Hermes 環境での APK `mmap` 高速起動推奨設定のため変更不要

### 3. 費用対効果低・トレードオフ悪化のため見送り（6 件）

- `HeroBoard.tsx:195-213` の `AnimatedDot` `width` アニメーション（スワイプ中 8 ドットのみで影響軽微、ワーム型デザインの見た目劣化を伴う）
- `SyncProvider.tsx:113-147` の `triggerSync` 依存 `isSyncing`（消費先 2 箇所のみで影響極小）
- `constants/index.ts:1, 98-100` の `SONG_CARD` モジュール評価時計算（サイズ影響極小）
- `use-debounce`（2.24 KB）/ `react-native-size-matters`（1.90 KB）の置換（実測サイズ極小）
- `ConfirmModal.tsx:39-40` の非遅延 `useState(new Animated.Value(...))`・`app/_layout.tsx:46` の `showAuthModal` 購読分離・`AddPlaylist.tsx:29-38`（低頻度画面・極小効果。※`AddPlaylist.tsx:122-127` の `memo` 比較 `children` 漏れのみバグ予防として任意修正可）
- `expo-image` の iOS `disableLibdav1d`（Android 単独では効果なし、iOS リリース実施時のみ検討）

---

## Stage 1〜4 実行ロードマップ

安全かつテスト・回帰検証しやすい順序で 4 段階に分けて実施する。

### Stage 1: 低リスク・即効のクイックウィン（完了: 2026-12-19）

- [x] **T1-4**: `useContentBottomPadding` / `HomeScreen` / `SongDetailScreen` の `currentSong` 購読最適化
- [x] **T1-6**: `useSearchScreen` 未使用 `rawQuery` 削除
- [x] **T1-11**: `useUser()` `enabled: !!userId`・`AuthProvider` 二重 `setSession` / `INITIAL_SESSION` 無効化抑止・二重リトライ（最大 12 回嵐）解消
- [x] **T1-2 + T1-3（前半）**: `QueryProvider` に `shouldDehydrateQuery` 追加＆`resumePausedMutations()` 非ブロッキング化
- [x] **T3-4**: `useSyncTrendSongs` `order` 重複バグ修正・`useGetPublicPlaylists` キー分離（`list`/`detail`）＆非公開更新時過剰無効化修正（公開時の `detail` 無効化・削除対応含む）・`clearQueryCache` MMKV 削除・`query-persistence-manager.ts` 削除
- [x] **T1-14**: React Compiler サイレント bailout 17 ファイル＋現行 ESLint エラー `usePlayHistory.ts` 1 件＝計 18 ファイル修正（`SongItem`, `PlaylistItem`, `playlist/[playlistId]` 未ログイン削除 UI バグ同時修正, `NetworkStatusBar` 初回アニメーション破損バグ同時修正, `usePlayHistory` ESLint 修正等）＋`.eslintrc.js` ルール復帰（`refs`: 既定 `"error"`、`immutability`/`set-state-in-effect`: `"warn"`）

### Stage 2: UI・メディアの体感レスポンス＆バッテリー劇的改善（完了: 2026-12-20）

- [x] **T1-5**（Stage 2-A 完了）: `SongItem` の `<MarqueeText>` 脱却（`<Text numberOfLines={1} ellipsizeMode="tail">` 統一＋`MarqueeText` 非アニメ分岐 `numberOfLines={1}` 追加）＋`LibraryLikedSection` スクロール強制再マウント撤廃
- [x] **T1-7 + T2-9**（Stage 2-A 完了）: `PlaylistDetailScreen` `ListHeaderComponent` / `ListEmptyComponent` Element 化（**`RenamePlaylistModal` 同期修正を同時実施**）・`PlaylistItem` 空画像不可視バグ修正＆親から幅渡し・`ListItem` シート親ホイスト・`expo-image` `recyclingKey`/`memory-disk`/`priority` 統一・`via.placeholder.com` 廃止
- [x] **T1-8 + T2-8**（Stage 2-B 完了）: 共通 `usePlaybackProgress` 導入（一時停止・BG・非再生曲ポーリング撤廃＋歌詞二分探索）＋**`spotlights.tsx` `useFocusEffect` 化を先行実施した上で** `<Tabs freezeOnBlur: true>` 導入
- [x] **T1-9 + T1-10 + T2-11**（Stage 2-B 完了）: `OnRepeatPlayerItem` `memo` 修正＆`useOnRepeatPlayer` プレイヤー最小化・BG 音声停止・`sourceLoad` 化＋`Player` `VideoBackground` 停止・`keepScreenOnWhilePlaying = false` ＋`SpotlightList` バッファ・キャッシュ・音声衝突・`visibleIndex` 修正＋`PlayerService` ネイティブキャッシュ・次曲先読み
- [x] **T2-10 + T3-3**（Stage 2-A 完了）: `SkeletonBox` アニメーション親集約（`SkeletonGroup`＋`cancelAnimation` 付与）・非表示モーダル／`BottomSheet` 遅延マウント

### Stage 3: データ層・SQLite・同期・オフライン DL の構造改善（完了: 2026-12-23）

- [x] **T1-1 + T2-2 + T2-7（PRAGMA / 孤立削除）**（Stage 3-A 完了）: `db.transaction` 同期コールバック＋`.run()` 修正・同期チャンク化＋差分算出 `inArray` 削除・SQLite PRAGMA 最適化（※`foreign_keys = ON` 単独有効化禁止）・孤立 `playlist_songs` 削除
- [x] **T2-1 + T2-13 + T2-3**（Stage 3-B 完了）: `SyncProvider` 自動同期クールダウン・`usePlaylistStatus` SQLite ローカルファースト化・いいねキー整合修正・`useActiveTrackSync` 3〜5 秒デバウンス＆`useOnPlay` 最小無効化
- [x] **T2-6 + T2-7（`lyrics` 除外 / インデックス）**（Stage 3-C 完了）: `addPlaylistSong` 5 → 2 往復化・検索/ジャンル/公開一覧軽量化＋SQLite 一覧 `lyrics` 除外（**`Player.tsx` 単曲遅延取得とセット実施**）＋Drizzle インデックス 3 本マイグレーション
- [x] **T2-4 + T2-5**（Stage 3-D 完了）: `convertToTracks` `readDirectoryAsync` O(1) 化＋`extras.originalSong` 撤廃・同期 `getQueue()` 排除＋`OfflineStorageService` / `useBulkDownload` の `.tmp` アトミック書込・キャンセル実中断・3 並列ワーカープール・孤立ファイル GC・状態統合
- [x] **T1-3（後半） + T3-2**（Stage 3-E 完了）: `AppInitializerProvider` の `setupPlayer()` 非ブロッキング化＋`SplashScreen` 連携・`ensurePlayerSetup()` Promise 共有待機・`supabase.auth` `AppState` リフレッシュ制御

### Stage 4: バンドル・アセット・ビルド設定の大型削減（Phase B と合流・実機スモークテスト必須）

- [x] **T1-12 + T2-12**（Stage 4-A 完了: 2026-12-23）: `lucide-react-native` 個別 import 化（Babel プラグイン）＋残存 `Ionicons` 15 ファイル Lucide 統一（-390 KB）＋`date-fns` 排除（-162.5 KB）＋`MaterialSymbols_400Regular.ttf` 除外（-967 KB） → **モジュール 4,259 → 2,459（-1,800 mods / -42.3%）、アセット 42 → 40（-1.36 MB）**
- [x] **T1-13**（Stage 4-B 完了: 2026-12-23 / 実機スモークテスト待ち）: `metro.config.js` `inlineRequires: true`（＋`experimentalImportSupport: true`）有効化
- [x] **T3-5**（Stage 4-B 完了: 2026-12-23 / ジャンル画像 WebP 化は任意）: Phase B 漏れ依存 4 件削除（`@react-navigation/bottom-tabs`, `@react-navigation/native`, `@testing-library/react`, `@testing-library/dom`）・`babel-preset-expo` の `devDependencies` 移動・`reset-project` 削除・`babel.config.js` / `metro.config.js` 整理・`app.json` `expo-sqlite` `enableFTS: false` 設定
- [x] **T3-1**（Stage 4-B `preview` 適用完了: 2026-12-23 / `production` 展開は実機回帰後）: `eas.json` `preview` プロファイルに `EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH=1` + `EXPO_UNSTABLE_TREE_SHAKING=1` を設定し Android エクスポート実測（`.hbc`: **6,062,304 B → 5,848,443 B / -208.8 KB**）

---

## 検証チェックリスト

### 共通チェック（各 Stage / PR ごと）

- [x] 型チェック: `npx tsc --noEmit`（エラー 0 件 — 2026-12-24 時点再確認済み）
- [x] Lint: `npm run lint` および `npx eslint . --ext .js,.jsx,.ts,.tsx`（0 errors, 0 warnings — 2026-12-24 時点再確認済み）
- [x] 単体テスト: `npm test -- --watchAll=false`（193/193 suites, `1,412 passed, 2 skipped, 1,414 total` — 2026-12-24 時点再確認済み）

### Stage 1 完了時（2026-12-19 検証済み）

- [x] React Compiler サイレント bailout 17 ファイル＋現行 ESLint エラー `usePlayHistory.ts` 1 件＝計 18 ファイルすべてがコンパイル成功（アクティブファイルの `CompileError` 0 件）かつ `.eslintrc.js` のルール復帰（`react-hooks/refs`: 既定 `"error"`、`immutability`/`set-state-in-effect`: `"warn"` 段階復帰）後に Lint エラー 0 件
- [x] 未ログイン状態で起動・タブ遷移しても `useUser()` の `SESSION_REQUIRED` エラーリトライが発生しない
- [x] 未ログイン時に公開プレイリスト詳細画面で削除 UI が露出しない
- [x] オフライン復帰起動時（保留ミューテーションあり）にローカル SQLite 読み込みがブロックされない
- [x] 曲切替時にホーム・検索・アカウント・ライブラリ画面の不要な再レンダリングが起きない

### Stage 2 完了時（実装・単体テスト検証済み / 実機消灯・MediaCodec 等は最終スモークテストで確認）

- [x] **Stage 2-B（実装・単体テスト検証済み）**: 再生一時停止中・バックグラウンド遷移中・非再生曲の楽曲詳細画面で `TrackPlayer.getProgress()` ポーリングが完全停止し、一時停止中のシークバー／歌詞タップで表示が即座に追従する
- [x] **Stage 2-B（実装・単体テスト検証済み）**: OnRepeat の前後スワイプでプリロードが機能し、バックグラウンド遷移時に音声が確実に停止する
- [x] **Stage 2-B（実装・単体テスト検証済み）**: フルプレイヤー一時停止中・OnRepeat 表示中に背面 `VideoBackground` が停止し、`keepScreenOnWhilePlaying = false` が設定される（端末実機消灯確認は最終スモークテストで実施）
- [x] **Stage 2-B（実装・単体テスト検証済み）**: Spotlights タブ入退出でメイン音楽が一時停止し、離脱時にヘッダー・ミニプレイヤー・`visibleIndex` が確実に復帰・リセットする（`freezeOnBlur: true` 下で検証）
- [x] **Stage 2-A（実装・単体テスト検証済み）**: 画像未設定のプレイリストが `PlaylistItem` で正常に表示され、`PlaylistDetailScreen` のリネーム・曲削除時にモーダル強制閉鎖や古いタイトル残留が起きない
- [x] **Stage 2-A（実装・単体テスト検証済み）**: `SongItem` の常時マーキー撤去・`LibraryLikedSection` スクロール強制再マウント撤廃、`SkeletonGroup` による 5 スケルトンのアニメーション親 1 本集約、および `BottomSheet` / 非表示モーダルの遅延マウント（閉じアニメーション連打耐性含む）が正常動作する

### Stage 3 完了時（2026-12-23 全件検証済み）

- [x] **Stage 3-A（実装・単体テスト・実 Drizzle 結合検証済み）**: 同期処理・いいね・プレイリスト削除・ログアウト清掃の SQLite トランザクションで途中エラー発生時に正しくロールバックされる（`clearUserLocalData.test.ts` 実 `ExpoSQLiteSession` 結合検証含む）
- [x] **Stage 3-C（実装・単体テスト・実 SQLite 検証済み）**: Drizzle マイグレーション（3 インデックス追加）が新規インストール・既存 DB アップグレード双方で正常適用され、`EXPLAIN QUERY PLAN` で 3 クエリすべてインデックスを使用することを確認
- [x] **Stage 3-C（実装・単体テスト検証済み）**: 一覧から `lyrics` 除外後もフルプレイヤー（`PlayerLyricsSection` 単曲遅延取得）・楽曲詳細画面で歌詞が正常表示される
- [x] **Stage 3-D（実装・単体テスト検証済み）**: 一括ダウンロードの途中キャンセルで通信が即中断され `.tmp` が残留せず、直後の再開始および「Delete All Downloads」後の実ディレクトリ清掃が正常動作する
- [x] **Stage 3-E（実装・単体テスト検証済み）**: コールドスタート直後の即時再生タップで `ensurePlayerSetup()` 待機後にエラーなく再生開始する

### Stage 4 完了時（Phase B 合流・実機スモークテスト）

- [x] `npx expo export --platform android` の出力サイズ・モジュール数をベースライン（`5,646,463 B` / `4,259 mods` / アセット 42 ファイル）と比較し、削減実測値を記録（2026-12-24 同条件 `--no-bytecode --dump-sourcemap` 比較: 通常 `4,030,881 B` / `2,458 mods` / アセット 40、Tree Shaking 有効 `3,911,407 B` / `2,463 mods` / アセット 40）
- [x] `npx expo-doctor` 全チェックパス（`21/21 checks passed`）＆Prebuild 後の `android/` 設定確認（`android/gradle.properties` の `expo.sqlite.enableFTS=false` および `AndroidManifest.xml` の `android:allowBackup="false"` 反映を確認済み。※`expo-build-properties` による `gif`/`webp`/R8/ABI 制限は Phase B 未実施のため既定値のまま）
- [ ] `inlineRequires: true` および実験的 Tree Shaking（`preview` プロファイル）適用後の**実機スモークテスト**（2026-12-24 時点: `adb devices` 未接続のため未実施。接続後に `preview` ビルドで実施。Android ネイティブパッチ反映のため APK の再ビルドも必要）:
  - 初回起動（SplashScreen → SQLite マイグレーション → 初回同期）
  - コールドスタート直後の即時再生タップ・同一曲再タップ（`ensurePlayerSetup()` のネイティブ ready 待機確認）
  - Google Sign-In / メールログイン・ログアウト
  - 楽曲再生・バックグラウンド再生・ロック画面コントロール・同期歌詞・次曲先読みキャッシュ
  - オフライン一括ダウンロード・キャンセル・オフライン再生・キャッシュ全削除
  - Spotlights / OnRepeat の動画＆音声プレビュー再生・スワイプ・バックグラウンド復帰

---

## Stage 1 実施記録（2026-12-19 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T1-4** | `hooks/common/useContentBottomPadding.ts`（`currentSong !== null` の boolean セレクタ化）、`app/(tabs)/index.tsx`（不要な `showPlayer`/`currentSong` 購読と No-op な `recentListStyle` 削除）、`app/(tabs)/song/[songId].tsx`（`Boolean(songId) && currentSong?.id === songId` セレクタ化） |
| **T1-6** | `hooks/common/useSearchScreen.ts`・`app/(tabs)/search.tsx`（未使用の `rawQuery` / `setRawQuery` / `onInputChange` 削除） |
| **T1-11** | `actions/user/getUser.ts`（`userId?` 引数追加で重複 `getSession()` 省略）、`hooks/data/useUser.ts`（`useAuth()` 連携＆`enabled: !!userId`）、`providers/AuthProvider.tsx`（`isSameSession` による二重 `setSession` 抑止・`INITIAL_SESSION`/`SIGNED_OUT` 無効化スキップ）、`providers/QueryProvider.tsx`（`shouldRetryQuery` で `RETRY_EXHAUSTED`/`SESSION_REQUIRED`/非リトライ性エラーを除外、ステータスコード判定は `/\b(401\|403\|404)\b/` の境界正規表現で厳密化） |
| **T1-2 + T1-3（前半）** | `providers/QueryProvider.tsx`（`dehydrateOptions.shouldDehydrateQuery` で純粋リモート 4 系統 `user`/`getPublicPlaylists`/`topPlayedSongs`/`songsByGenre` のみ永続化、`onSuccess` 内の `resumePausedMutations()` を非ブロッキング化） |
| **T3-4** | `hooks/sync/useSyncTrendSongs.ts`（`runQuery` コールバック内でクエリ再構築）、`hooks/data/useGetPublicPlaylists.ts`・`app/(tabs)/playlist/[playlistId].tsx`（公開一覧 `"list"` と詳細 `"detail"` へキー分離）、`hooks/mutations/useMutatePlaylist.ts`（公開プレイリスト判定による非公開時過剰無効化抑止＋公開時の `rename`/`togglePublic` で `"list"` と `"detail"` 両方を無効化、`remove` 時は `"detail"` を `removeQueries` して削除直後の古い詳細キャッシュ残留を防止）、`hooks/common/useStorageInfo.ts`（`mmkvPersister.removeClient()` 追加）、`lib/storage/query-persistence-manager.ts` および対応テスト削除 |
| **T1-14 + 併発バグ修正 + `.eslintrc.js` 復帰** | サイレント bailout 17 ファイル＋現行 ESLint エラー `usePlayHistory.ts` 1 件＝計 18 ファイルを修正（Reanimated 4 `SharedValue.set()` 化、`PlaylistItem` 誤 `"worklet"` 削除、`playlist/[playlistId]` の `isOwner` 事前算出による**未ログイン時削除 UI 露出バグ修正**、`NetworkStatusBar` の Reanimated 4 移行＋`cancelAnimation` による**初回スライドイン破損バグ修正**、`SpotlightList`/`OnRepeatPlayerList` の FlashList 向け参照固定＋stale closure 解消、外部ヘルパー分離等）。`.eslintrc.js` は `react-hooks/refs` を既定 `"error"` へ完全復帰し、`react-hooks/immutability`・`react-hooks/set-state-in-effect` を `"warn"` へ段階復帰 |

### 実測検証結果（Stage 1 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 型エラー 0 件 |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx` / `npm run lint`) | **PASS（0 errors, 8 warnings）** | 警告内訳: Phase B 削除予定の未使用 `components/item/GenreCard.tsx:101-103,108-110` の `react-hooks/immutability` 6 件（アクティブファイルは 0 件）、`components/player/NextSong.tsx:98`・`components/playlist/AddPlaylist.tsx:31` の `react-hooks/set-state-in-effect` 各 1 件（`NextSong.tsx` は Stage 3 T2-4 の `useQueueStore` 移行時に解消予定） |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 134 ファイル走査で **121 ファイル `CompileSuccess`**。Stage 1 対象 18 ファイル（サイレント bailout 17＋`usePlayHistory.ts` 1）は全件 `CompileSuccess`（残存エラーは未使用 `GenreCard.tsx` のみ） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（176/176 suites）** | 最終実測 `1215 passed, 2 skipped, 1217 total`（新規追加: `useContentBottomPadding.test.ts`, `useUser.test.tsx`、および `useMutatePlaylist.test.tsx`・`QueryProvider.test.tsx` へのレビュー指摘境界ケース追加） |

---

## Stage 2-A 実施記録（2026-12-19 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T1-5** | `components/item/SongItem.tsx`（`<MarqueeText>` を撤去し標準 `<Text numberOfLines={1} ellipsizeMode="tail">` へ統一、未使用となった `pauseTitleAnimation` prop を整理）、`components/common/MarqueeText.tsx`（非アニメ分岐 `<Text>` へ `numberOfLines={1} ellipsizeMode="tail"` を追加）、`components/library/LibraryLikedSection.tsx`（`isScrolling` state・350ms タイマー・スクロールハンドラ 4 種を撤去しスクロール時の強制再マウントを排除）、`__tests__/performance/optimization-benchmarks.test.tsx`（`SongItem` レンダー計測を廃止済み `MarqueeText` モックから `useRouter` モックへ更新） |
| **T1-7** | `app/(tabs)/playlist/[playlistId].tsx`（`ListHeaderComponent` / `ListEmptyComponent` をトップレベル `PlaylistDetailHeader` / `PlaylistDetailEmpty` の React Element 渡しへ変更し強制再マウントを解消）、`components/playlist/RenamePlaylistModal.tsx`（`visible` 時のみ `<RenamePlaylistForm key={initialTitle} />` をマウントし、`set-state-in-effect` なしで最新タイトル同期を実現） |
| **T2-9** | `components/item/PlaylistItem.tsx`（`isImageLoaded` / `opacity` 二重フェードを廃止しネイティブ `transition` へ一本化して**空画像・読込失敗時のカード永久不可視バグを解消**、optional `width` 追加＋親からの幅渡しでセル毎の `useWindowDimensions` 購読を排除）、`app/(tabs)/search.tsx`・`components/library/LibraryPlaylistsSection.tsx`（親で 1 回のみカード幅算出）、`components/item/ListItem.tsx`（optional `onOpenMenu` 追加＋未指定時後方互換フォールバック）、`app/(tabs)/search.tsx`・`app/(tabs)/genre/[genre].tsx`・`app/(tabs)/playlist/[playlistId].tsx`（`ItemOptionsSheet` を各画面に 1 つずつホイスト、`isOwner`/`onDelete`/`currentPlaylistId` 整合維持）、`components/board/HeroBoard.tsx`・`app/(tabs)/playlist/[playlistId].tsx`・`app/(tabs)/song/[songId].tsx`・`components/item/ItemOptionsModal.tsx`・`components/playlist/PlaylistOptionsSheet.tsx`・`components/common/Header.tsx`（`cachePolicy="memory-disk"` / `recyclingKey` / ヒーロー `priority="high"` 統一）、`app/(tabs)/account.tsx`（`https://via.placeholder.com/150` を完全廃止しローカルのイニシャル／`User` アイコン View へ置換） |
| **T2-10** | `components/common/SkeletonBox.tsx`（Context ベースの `SkeletonGroup` と共通 `useShimmerAnimation()`＋`cancelAnimation` クリーンアップを実装し、単体利用時は `StandaloneSkeletonBox` で後方互換フォールバック）、`HomeSkeleton.tsx`（16→1 本）・`GridSkeleton.tsx`（20→1 本）・`SongDetailSkeleton.tsx`（22→1 本）・`PlaylistDetailSkeleton.tsx`（28→1 本）・`ListSkeleton.tsx`（最大 30→1 本）を `<SkeletonGroup>` でラップ |
| **T3-3** | `components/common/BottomSheet.tsx`（初回 `visible={false}` で `null` を返す遅延マウント化、閉じアニメーション中の連打再オープンは `cancelAnimation` + `finished === true` ガード＋レンダー中 `isRendered` 同期で安全保護、`animated={false}` もタイマー cleanup 付きで安全アンマウント）、`components/playlist/PlaylistOptionsMenu.tsx`（`BulkDownloadModal` / `RenamePlaylistModal` / `CustomAlertDialog` を各表示フラグで遅延マウント）、`components/playlist/CreatePlaylist.tsx`（`CreatePlaylistSheetContent` 切り出しで非表示時の `TextInput autoFocus` 常駐を排除）、`components/download/BulkDownloadButton.tsx`（`BulkDownloadModal` を `modalVisible` 時のみ遅延マウント） |

### 実測検証結果（Stage 2-A 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 型エラー 0 件 |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 8 warnings）** | Stage 1 時点の既存 8 件から**新規警告 0 件**（内訳: 未使用 `components/item/GenreCard.tsx` の `react-hooks/immutability` 6 件、`components/player/NextSong.tsx:98`・`components/playlist/AddPlaylist.tsx:31` の `react-hooks/set-state-in-effect` 各 1 件） |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 134 ファイル走査で **121 ファイル `CompileSuccess`**（残存は Phase B 削除予定の未使用 `GenreCard.tsx` のみ） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（180/180 suites）** | 最終実測 `1267 passed, 2 skipped, 1269 total`（新規追加 4 スイート: `RenamePlaylistModal.test.tsx`, `ItemOptionsModal.test.tsx`, `PlaylistOptionsSheet.test.tsx`, `BottomSheet.test.tsx`、`optimization-benchmarks.test.tsx` 含む全スイート通過） |

> 補足（レビュー時の既存コード気づき・非ブロッカー）: `components/playlist/PlaylistOptionsMenu.tsx:41` に既存の `const isOwner = session?.user.id === userId;` が残存しているため（`playlist/[playlistId].tsx` 側では Stage 1 で修正済み）、今後の整理時に `Boolean(session?.user?.id && userId && session.user.id === userId)` へ揃えると未ログイン時の防御がさらに堅牢になる。

---

## Stage 2-B 実施記録（2026-12-20 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **共通基盤** | `hooks/common/useAppState.ts`（参照カウント方式の単一 `AppState` 購読フック `useAppState`＋イベント駆動 `subscribeAppStateChange`）、`lib/audio/videoPlayerConfig.ts`（`VIDEO_CACHE_MAX_SIZE_BYTES=100MB`・`PREVIEW_BUFFER_OPTIONS`・iOS HLS/ローカル除外の `isCacheableRemoteMediaUrl`・`createCachedVideoSource`）、`__mocks__/@rntp/player.ts`（`clearCache`, `Event.PlaybackStateChanged`/`IsPlayingChanged`, `cached: 0` 追加）、`__mocks__/expo-video.ts`・`jest.setup.js`（SDK 57 追従・`useFocusEffect` モック） |
| **T1-8** | `hooks/audio/usePlaybackProgress.ts`（`enabled && isPlaying && appState === "active"` 時のみポーリング・`Progress` 4 フィールド完全対応・`notifyPlaybackSeek`/`subscribePlaybackSeek`・`Event.IsPlayingChanged`/`PlaybackStateChanged`/`MediaItemTransition` 同期・例外フォールバック）、`hooks/audio/useAudioPlayer.ts`（`seekTo` で `notifyPlaybackSeek` 呼び出し）、`components/player/MiniPlayer.tsx`（500ms 共通フック化＋`isActive` prop＋`memo` 比較追加）、`components/player/PlayerProgress.tsx`（200ms 共通フック化＋`isPlaying`/`isActive` prop＋`notifyPlaybackSeek` による他表示との連動楽観更新）、`components/player/lyric.tsx`（`findActiveLyricIndex` 二分探索＋`activeIndex` state 化による行変化時のみ再レンダー＋`key={lyrics}`＋`useProgress` 撤廃） |
| **T2-8** | `app/(tabs)/spotlights.tsx`（`freezeOnBlur: true` 下での復帰保証のため `useFocusEffect` 化＋フォーカス時 `TrackPlayer.pause()`＋離脱時 `setVisibleIndex(0)`）、`app/(tabs)/song/[songId].tsx`（`SongDetailPlayButton` 分離で `useIsPlaying` 購読を局所化＋`songQueue` `useMemo` 化＋`Lyric` に `isCurrentTrack={isFocused && isCurrentSong}`）、`app/(tabs)/_layout.tsx`（`<Tabs screenOptions={{ freezeOnBlur: true }}>` 導入） |
| **T1-9** | `hooks/audio/useOnRepeatPlayer.ts`（200ms ポーリング撤廃→`sourceLoad`/`statusChange` イベント駆動シーク、`useShouldPlay` で `AppState` 連動停止＆BG 音声リーク解消、`keepScreenOnWhilePlaying = false`・`PREVIEW_BUFFER_OPTIONS`・`createCachedVideoSource` 適用、動画なし曲向け `useOnRepeatAudioPlayer` 分離）、`components/onRepeat/player/OnRepeatPlayer.tsx`（`usePlayControls` を親 1 箇所へホイスト）、`OnRepeatPlayerList.tsx`（`onPlayFull` 伝播）、`OnRepeatPlayerItem.tsx`（`memo` 比較へ `isPreloading`/`onPlayFull` 追加、範囲外 0 プレイヤー化、動画なし曲の音声プレイヤー 1 個化） |
| **T1-10** | `components/player/Player.tsx`（`VideoBackground` を `isPlaying && appState === "active"` 連動＋`keepScreenOnWhilePlaying = false`＋`PREVIEW_BUFFER_OPTIONS`＋`createCachedVideoSource` 化、`isActive` による背面動画アンマウント＆`PlayerProgress`/`Lyric` 非アクティブ伝播、`MemoizedPlayer` 比較更新）、`components/player/PlayerContainer.tsx`（`isActive={!showOnRepeatPlayer}` 伝播） |
| **T2-11** | `hooks/audio/useSpotlightPlayer.ts`（`createCachedVideoSource`＋`PREVIEW_BUFFER_OPTIONS` 適用）、`components/spotlights/SpotlightItem.tsx`（`visibleIndex` 前後 1 件以内のみ `SpotlightVideoLayer` をマウント）、`services/PlayerService.ts`（`TrackPlayer.setupPlayer` に `cache: { maxSizeBytes: 150MB, preloading: { window: 1 } }` 追加＋`VideoPlayer` 生成前の `setVideoCacheSizeAsync(100MB)` 設定）、`hooks/common/useStorageInfo.ts`（`clearQueryCache` で `TrackPlayer.clearCache()` と `clearVideoCacheAsync()` も安全呼び出し） |

### 実測検証結果（Stage 2-B 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 型エラー 0 件（`Progress.cached` および `renderHook` 型引数も解消） |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 8 warnings）** | 既存ベースライン 8 件と完全一致・**新規警告 0 件**（内訳: 未使用 `components/item/GenreCard.tsx` の `react-hooks/immutability` 6 件、`components/player/NextSong.tsx:98`・`components/playlist/AddPlaylist.tsx:31` の `react-hooks/set-state-in-effect` 各 1 件） |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 136 ファイル走査で **135 ファイルエラーなし / 123 ファイル `CompileSuccess`**（残存は Phase B 削除予定の未使用 `GenreCard.tsx` のみ） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（184/184 suites）** | 最終実測 `1313 passed, 2 skipped, 1315 total`（新規追加 4 スイート: `useAppState.test.ts`, `videoPlayerConfig.test.ts`, `usePlaybackProgress.test.ts`, `tabs_layout.test.tsx`） |

---

## Stage 3-A 実施記録（2026-12-20 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **共通基盤** | `lib/db/batchUtils.ts`（チャンクサイズ定数 `SONG_UPSERT_CHUNK_SIZE=50` / `SPOTLIGHT_UPSERT_CHUNK_SIZE=100` / `PLAYLIST_UPSERT_CHUNK_SIZE=100` / `PLAYLIST_SONG_UPSERT_CHUNK_SIZE=200` / `LIKED_SONG_UPSERT_CHUNK_SIZE=200` / `DELETE_ID_CHUNK_SIZE=500`、`chunkArray`・`getStaleIds`・`yieldToEventLoop`）、`__tests__/lib/db/batchUtils.test.ts`（新規 12 ケース） |
| **T1-1** | `actions/auth/clearUserLocalData.ts`（1 箇所）・`actions/playlist/deletePlaylist.ts`（1 箇所）・`actions/song/toggleLike.ts`（2 箇所）・`hooks/sync/useSyncLikedSongs.ts`（2 箇所）・`hooks/sync/useSyncPlaylists.ts`（2 箇所）の `db.transaction` を同期コールバック＋`.run()` 形式へ修正。`__tests__/actions/clearUserLocalData.test.ts`（新規、実 Drizzle `ExpoSQLiteSession` 結合テストで `begin -> delete×4 -> commit` / 途中エラー時 `rollback` を検証）および `deletePlaylist.test.ts`・`toggleLike.test.ts`・`useSyncLikedSongs.test.tsx`・`useSyncPlaylists.test.tsx`・`__tests__/hooks/like/useLike.test.tsx` のモックを同期＋非 Promise ガード＋`.run()` 対応へ更新 |
| **T2-2** | `hooks/sync/useSyncSongs.ts`（50 件チャンク Upsert＋チャンク間 `yieldToEventLoop`）・`hooks/sync/useSyncSpotlights.ts`（100 件チャンク Upsert＋チャンク間 `yieldToEventLoop`）・`hooks/sync/useSyncLikedSongs.ts`（200 件チャンク Upsert＋`notInArray` 撤廃→`tx.select().all()` + `getStaleIds` + 500 件 `inArray` 削除）・`hooks/sync/useSyncPlaylists.ts`（100/200 件チャンク Upsert＋既存 ID 差分算出 + 500 件 `inArray` 削除） |
| **T2-7（前半: PRAGMA / 孤立削除）** | `lib/db/client.ts`（`SQLITE_INIT_PRAGMAS`: `busy_timeout = 5000` / `journal_mode = WAL` / `synchronous = NORMAL` / `cache_size = -8000` / `temp_store = MEMORY`。`SyncProvider` 並列同期との競合回避のため `foreign_keys = ON` は未設定）、`__tests__/lib/db/client.test.ts`（新規）、`hooks/sync/useSyncPlaylists.ts`（リモート空時・一部削除時ともに削除対象プレイリスト配下の孤立 `playlist_songs` を先に削除） |

### 実測検証結果（Stage 3-A 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 最終 `useLike.test.tsx` 修正後の再実行含め型エラー 0 件 |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 8 warnings）** | 既存ベースライン 8 件と完全一致・**新規警告 0 件** |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 136 ファイル走査で **135 ファイルエラーなし / 123 ファイル `CompileSuccess`**（`hooks/sync/*` 7/7 `CompileSuccess`、残存は未使用 `GenreCard.tsx` のみ） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（187/187 suites）** | 全スイート初回実行で `186 passed, 1 failed`（旧 `async` モック残存の `useLike.test.tsx` のみ）。修正後の単体再実行で `7/7 passed` を確認し、合計 `187/187 suites`（`1341 passed, 2 skipped, 1343 total`、新規 3 スイート: `batchUtils.test.ts`, `client.test.ts`, `clearUserLocalData.test.ts`） |

---

## Stage 3-B 実施記録（2026-12-20 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T2-1** | `providers/SyncProvider.tsx`（`AUTO_SYNC_COOLDOWN_MS = 5分`・`isWithinSyncCooldown` 追加、自動同期のみ MMKV `SYNC_STORAGE_KEY` を直接参照してクールダウン判定、手動 `triggerSync()` は強制実行を維持）、`providers/AuthProvider.tsx`（`SIGNED_OUT` 時に `storage.delete(SYNC_STORAGE_KEY)`）、`hooks/sync/useSyncBase.ts`（死んだ `staleTime: 5分` を `0` へ整理し責務をコメント明記） |
| **T2-13（前半: `usePlaylistStatus`）** | `actions/playlist/getSongPlaylistStatus.ts`（Supabase 参照を撤廃し SQLite `playlistSongs`×`playlists` JOIN + 重複排除 + エラー時 `[]` フォールバックへローカルファースト化）、`hooks/data/usePlaylistStatus.ts`（`Set` 化・`staleTime`/`gcTime`/`networkMode: "always"` 追加）、`components/playlist/AddPlaylistModal.tsx`（重複 `fetchAddedStatus()`/`useEffect`/`onSettled` 削除）、`hooks/sync/useSyncPlaylists.ts`・`hooks/mutations/useMutatePlaylist.ts`（`remove` 時に `[CACHED_QUERIES.playlistStatus]` 無効化を追加） |
| **T2-13（後半: いいねキー整合）** | `constants/queryKeys.ts`（`likedSongs(userId)` / `likeStatus(userId, songId)` 追加）、`hooks/data/useGetLikedSongs.ts`、`hooks/data/useLikeStatus.ts`（`[likedSongs, userId, "status", songId]` へ統一）、`hooks/mutations/useLikeMutation.ts`（確定値 `setQueryData(statusKey)`＋一覧のみ `exact: true` 無効化で他曲 `useLikeStatus` 連鎖再クエリを排除）、`hooks/sync/useSyncLikedSongs.ts`（`queryKeys.likedSongs(userId)` でユーザー配下一括無効化） |
| **T2-3** | `hooks/audio/useActiveTrackSync.ts`（`PLAY_COUNT_DEBOUNCE_MS = 3000`・Effect #1 UI 即同期 / Effect #2 3 秒継続再生後カウントへ分離、連続スキップを `clearTimeout` キャンセル）、`hooks/audio/useOnPlay.ts`（7 系統一斉 `invalidateQueries` を撤廃し、`applyPlayCountPatchToCache` 抽出で単曲＋配列 5 系統を直接パッチ、`topPlayedSongs` のみ `refetchType: "none"` で stale 化） |

### 実測検証結果（Stage 3-B 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 初回 `useActiveTrackSync.test.ts` の `rerender()` 引数不足 6 件を `rerender(undefined)` に修正後、再実行で 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 8 warnings）** | 既存ベースライン 8 件と完全一致・**新規警告 0 件**（`useOnPlay.ts` 修正後の単体 lint も 0 errors / 0 warnings） |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 136 ファイル走査。初回 `useOnPlay.ts` の `try/catch` 内ループによる `CompileError` を `applyPlayCountPatchToCache` 抽出で解消し単体 `CompileSuccess` を確認（135 ファイルエラーなし / 123 ファイル `CompileSuccess`、対象 12 ファイル全件 `CompileSuccess`、残存は未使用 `GenreCard.tsx` のみ） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（187/187 suites）** | `1354 passed, 2 skipped, 1356 total`（修正後の `useOnPlay.test.tsx`・`useActiveTrackSync.test.ts` 単体再実行も `2/2 suites, 8/8 passed`） |

---

## Stage 3-C 実施記録（2026-12-20 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **共通カラム投影・上限** | `lib/db/songColumns.ts`（`SONG_LIST_COLUMNS`: SQLite `songs` の `lyrics` 除外 17 カラム、`SUPABASE_SONG_LIST_COLUMNS`: `lyrics`/`duration` 除外 11 カラム、`SUPABASE_PLAYLIST_COLUMNS`: `user_name` 含む 7 カラム、`SUPABASE_LIST_LIMIT = 50`）、`__tests__/lib/db/songColumns.test.ts`（新規） |
| **T2-7（`lyrics` 除外 + 遅延取得）** | `components/player/Player.tsx`（`PlayerLyricsSection` 分離で `initialLyrics === undefined` 時のみ `useGetLocalSongById(songId)` 単曲遅延取得、`MemoizedPlayer` 比較へ `lyrics` 追加）、SQLite 一覧 6 クエリを `SONG_LIST_COLUMNS` 化（`useGetLocalSongs.ts`, `useGetLikedSongs.ts`, `useGetPlaylistSongs.ts`, `useGetLocalTrendSongs.ts`, `useGetLocalRecommendations.ts`, `actions/download/getDownloadedSongs.ts`）、`__tests__/actions/getDownloadedSongs.test.ts`（新規） |
| **T2-7（インデックス 3 本）** | `lib/db/schema.ts` に `playlists_user_id_idx`・`spotlights_created_at_idx`・部分インデックス `songs_downloaded_idx WHERE "songs"."song_path" IS NOT NULL` を追加、`npx drizzle-kit generate --name add_missing_indexes` で `drizzle/0004_add_missing_indexes.sql`（`CREATE INDEX` 3 本のみ）・`0004_snapshot.json`・`_journal.json`・`migrations.js` を生成、`__tests__/lib/db/migrations.test.ts`（新規） |
| **T2-6（RTT 削減 / 並列化）** | `actions/playlist/assertPlaylistOwnership.ts`（`id, image_path` 返却）、`actions/playlist/updatePlaylistImage.ts`（`skipOwnershipCheck` + `.is("image_path", null).select("id")` 条件付き更新 + ローカル SQLite `isNull` 条件付き更新）、`actions/playlist/addPlaylistSong.ts`（設定済み 2 往復完了、未設定時はローカル `originalImagePath` 優先 + `skipOwnershipCheck` 1 往復）、`actions/playlist/getPublicPlaylistById.ts`（`Promise.all` 並列化 + `lyrics` 除外）、`actions/song/toggleLike.ts`（ベストエフォート `increment_like_count` RPC を非ブロッキング化）、`__tests__/actions/getPublicPlaylistById.test.ts`（新規） |
| **T2-6（一覧軽量化）** | `actions/song/getSongsByTitle.ts`・`actions/song/getSongsByGenre.ts`（`SUPABASE_SONG_LIST_COLUMNS` + `.limit(50)`）、`actions/playlist/getPlaylistsByTitle.ts`（`SUPABASE_PLAYLIST_COLUMNS` + `.limit(50)`）、`actions/playlist/getPublicPlaylists.ts`（`SUPABASE_PLAYLIST_COLUMNS`）、`__tests__/actions/getPlaylistsByTitle.test.ts`・`getPublicPlaylists.test.ts` を実アクション検証へ刷新、`__mocks__/supabase.ts` に `mockIs` / `mockMaybeSingle` を非破壊追加 |

### 実測検証結果（Stage 3-C 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | 初回 `getPublicPlaylistById.ts` の Supabase 結合推論キャスト 1 件を `unknown` 経由へ修正後、再実行で 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 8 warnings）** | 既存ベースライン 8 件と完全一致・**新規警告 0 件**（`getPublicPlaylistById.ts` 修正後の単体 lint も 0/0） |
| React Compiler 全走査 (`babel-plugin-react-compiler@1.0.0`) | **PASS（アクティブ `CompileError` 0 件）** | `app/`・`components/`・`hooks/`・`providers/` 全 136 ファイル走査（135 ファイルエラーなし / 123 ファイル `CompileSuccess`、対象 6 ファイル全件 `CompileSuccess`、残存は未使用 `GenreCard.tsx` のみ） |
| 実 SQLite マイグレーション & 実行計画 (`node:sqlite`) | **PASS** | 新規（0000→0004）・既存 DB アップグレード（0000→0003＋データ保持→0004）双方成功。`EXPLAIN QUERY PLAN`: `playlists_user_id_idx` (`SEARCH`)・`spotlights_created_at_idx` (`SCAN`)・`songs_downloaded_idx` (`SEARCH`) の全 3 本が使用されることを確認 |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（191/191 suites）** | `1377 passed, 2 skipped, 1379 total`（新規 4 スイート: `songColumns.test.ts`, `getDownloadedSongs.test.ts`, `migrations.test.ts`, `getPublicPlaylistById.test.ts`） |

---

## Stage 3-D 実施記録（2026-12-23 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T2-4（TrackPlayer 変換 O(1) 化・Binder 削減・同期 `getQueue()` 排除）** | `hooks/audio/TrackPlayer/utils.ts`（`readDirectoryAsync` 最大 2 回で既存ファイル `Set` を構築し曲ごとの `getInfoAsync` を O(1) 照合へ置換、欠損は `clearLocalPaths` で非同期一括修復、`MediaItem.extras.originalSong` 撤廃）、`hooks/audio/TrackPlayer/types.ts`・`useQueueStore.ts`（write-only `currentQueue` 廃止、`queue: MediaItem[]`・`songMap: Record<string, Song>` 追加）、`hooks/audio/TrackPlayer/hooks.ts`（JS 側 `queue`/`songMap` 管理により `removeUpcomingTracks`・`shuffleQueue`・`addToQueue` の同期 `TrackPlayer.getQueue()` を排除）、`actions/song/getLocalSongById.ts`（新規）・`hooks/audio/useActiveTrackSync.ts`（`songMap` → `useQueueStore.songMap` → SQLite 単曲フォールバックへ移行）、`components/player/NextSong.tsx`（`useQueueStore.queue` と `activeTrack?.mediaId` による `useMemo` 算出へ移行し `TrackPlayer.getQueue()` / `getActiveMediaItemIndex()` を撤廃） |
| **T2-5（オフライン DL アトミック書込・実中断・並列化・GC・状態統合）** | `services/OfflineStorageService.ts`（`ensureDownloadDirectory` メモ化、音声・画像双方の `.tmp` ダウンロード → 0 バイト検証 → `moveAsync` アトミック確定、`createDownloadResumable` + `AbortSignal` による `cancelAsync()` 実中断＆`.tmp` 削除、`deleteSongsBatch` による一括削除、`inFlightDownloads` 保護付き `cleanupOrphanedFiles` と `clearAllDownloads` の実ディレクトリ清掃）、`hooks/downloads/useBulkDownload.ts`（`useDownloadedSongs` キャッシュからの `Set` 派生へ状態統合、`BULK_DOWNLOAD_CONCURRENCY = 3` 並列ワーカープール、`AbortController` + 世代トークンによる実中断とキャンセル直後の再開始対応、`deleteSongsBatch` 利用および `CACHED_QUERIES.downloadStatus` 無効化追加） |

### 実測検証結果（Stage 3-D 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | プロダクション・テスト全ファイル 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 7 warnings）** | 変更 9 ファイル単体 lint は 0 errors / 0 warnings。全体警告は Stage 3-C の 8 件から 7 件へ減少（`NextSong.tsx` の `set-state-in-effect` 警告解消） |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（191/191 suites）** | `1363 passed, 2 skipped, 1365 total`（`utils.edge.test.ts`, `metadata_persistence.test.ts`, `hooks.test.ts`, `useQueueStore.test.ts`, `useActiveTrackSync.test.ts`, `NextSong.test.tsx`, `OfflineStorageService.test.ts`, `useBulkDownload.test.ts` を新仕様へ更新・拡充） |

---

## Stage 3-E 実施記録（2026-12-23 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T1-3（後半: `setupPlayer` 非ブロッキング化 + `SplashScreen` 連携）** | `services/PlayerService.ts`（進行中セットアップ Promise を共有する `ensurePlayerSetup()` を追加し、同期例外発生時も含め完了後に `setupPromise` を確実にクリア、`__resetPlaybackService()` も対応）、`providers/AppInitializerProvider.tsx`（UI 描画ゲートを `isMigrated` のみに変更し `ensurePlayerSetup()` をバックグラウンド並列実行、失敗時は子要素を維持した非ブロッキングの `Player Error`＋`Retry` バナーを表示、DB マイグレーション確定時に `onReady` を 1 回発火）、`app/_layout.tsx`（フォント読込直後の `SplashScreen.hideAsync()` を廃止し、`AppInitializerProvider` の `onReady` と協調して解除するよう変更）、`hooks/audio/useAudioPlayer.ts`・`hooks/audio/TrackPlayer/hooks.ts`（`togglePlayPause`・`seekTo`・`playNextSong`・`playPrevSong`・`setRepeat`・`shuffleQueue`・`unshuffleQueue`・`resetQueue` に `await ensurePlayerSetup()` を追加、`updateQueueWithContext`・`addToQueue` は `Promise.all([ensurePlayerSetup(), convertToTracks(songs)])` で並列待機、`togglePlayPause` 内の `TrackPlayer.isPlaying()` も `ensurePlayerSetup()` 完了後へ移動） |
| **T3-2（`supabase.auth` `AppState` 自動リフレッシュ制御）** | `providers/AuthProvider.tsx`（既存の単一購読基盤 `subscribeAppStateChange` と `AppState.currentState` を連携し、`active` 時のみ `supabase.auth.startAutoRefresh()`、非 `active`（`background`/`inactive`）時およびアンマウント時に `supabase.auth.stopAutoRefresh()` を呼び出すよう制御） |

### 実測検証結果（Stage 3-E 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | プロダクション・テスト全ファイル 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 7 warnings）** | 変更 6 ファイル単体 lint は 0 errors / 0 warnings。全体警告は Stage 3-D の 7 件から新規増加なし |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（191/191 suites）** | `1368 passed, 2 skipped, 1370 total`（`PlayerService.test.ts`, `AppInitializerProvider.test.tsx`, `_layout.test.tsx`, `AuthProvider.test.tsx`, `useAudioPlayer.test.ts`, `TrackPlayer/hooks.test.ts` を更新・拡充） |

---

## Stage 1〜3 横断監査・ハードニング修正記録（2026-12-23 完了）

Stage 3 完了後に並列監査を実施し、以下のエッジケース・競合修正を反映して全テストを再検証した。

- **Stage 3-D/3-E 監査修正（High/Medium 7 件＋軽微 2 件）**: `TrackPlayer/utils.ts`（`readDirectoryAsync` 失敗時の `null` 返却と `getInfoAsync` フォールバック・NFC 正規化）、`TrackPlayer/hooks.ts`（`unshuffleQueue` 先頭側除去、`addToQueue` 世代検証・範囲クランプ・シャッフル時 `originalQueue` 保持）、`OfflineStorageService.ts`（呼び出し元参照カウント＋キャンセル直後再要求の `.tmp` 清掃待機、`ensureDownloadDirectory` 例外再送出、`setLocalPaths` 失敗時ロールバック、`clearAllDownloads` の進行中 DL 中断待機）、`useBulkDownload.ts`（`song.id` 重複排除、`cancel()` 時キャッシュ無効化）、`AuthProvider.tsx`（iOS `"unknown"` 初期状態保護）、`PlayerService.ts` / `AppInitializerProvider.tsx`（`setCommands` 失敗の再試行許容、`subscribePlayerSetupSuccess` によるバナー自動解除）、`NextSong.tsx`（`activeIndexHint` による重複 `mediaId` 解決）、`app/_layout.tsx`（`preventAutoHideAsync` 拒否吸収）
- **Stage 1〜3 横断監査 High 3 件**: `AppInitializerProvider.tsx`（マイグレーション完了直後の `useLayoutEffect` で `PRAGMA foreign_keys = OFF;` を再適用）、`AuthProvider.tsx`（`SIGNED_OUT` を挟まない直接アカウント切替でもローカル DB・`SYNC_STORAGE_KEY`・ユーザーキャッシュを清掃）、`useSpotlightPlayer.ts`（`useAppState()` によるバックグラウンド一時停止、`keepScreenOnWhilePlaying = false`、`resolvedSource` メモ化）
- **最終検証結果**: `npx tsc --noEmit` **PASS（0 errors）** / `npx eslint . --ext .js,.jsx,.ts,.tsx` **PASS（0 errors, 7 warnings）** / `npm test -- --watchAll=false` **PASS（191/191 suites, 1,372 passed, 2 skipped, 1,374 total）**

---

## Stage 4-A 実施記録（2026-12-23 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T1-12（`lucide-react-native` 個別 import 化）** | `scripts/babel-plugin-lucide-imports.js`（新規: `node_modules/lucide-react-native/dist/esm/lucide-react-native.js` から全エイリアス含む正確なマッピングを構築し、非テストビルド時に `lucide-react-native/dist/esm/icons/<name>.js` へ自動変換）、`babel.config.js`（`!api.env("test")` 時のみプラグイン有効化） |
| **T2-12（`MaterialSymbols` 除外・`Ionicons` 統一・`date-fns` 排除）** | `lib/stubs/materialSymbolsStub.ts`（新規）・`metro.config.js`（`@expo-google-fonts/material-symbols/*` をスタブへリダイレクトし 967 KB フォントを除外）、残存 `@expo/vector-icons/Ionicons` 15 ファイル（`app/(tabs)/playlist/[playlistId].tsx`, `TrendBoard.tsx`, `ConfirmModal.tsx`, `CustomToast.tsx`, `Error.tsx`, `LikeButton.tsx`, `NetworkStatusBar.tsx`, `SettingItem.tsx`, `app/(tabs)/account.tsx`, `BulkDownloadModal.tsx`, `DownloadButton.tsx`, `ListItem.tsx`, `SongItem.tsx`, `OnRepeatPlayer.tsx`, `DeletePlaylistSongsBtn.tsx`, `SearchHistory.tsx`）を `lucide-react-native` へ統一、`lib/utils/trendFilter.ts` を月末・うるう年丸め対応の純粋 TS へ置換、`package.json`・`package-lock.json` から `@expo/vector-icons`・`date-fns` を削除し、`jest.setup.js` およびテスト 23 ファイルの旧 `@expo/vector-icons` モックを整理 |

### 実測検証結果（Stage 4-A 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| Android バンドル実測 (`npx expo export --platform android --clear`) | **大幅削減確認** | モジュール数: `4,259` → **`2,459`（-1,800 mods / -42.3%）**、バンドル時間: `75.6s` → **`36.3s`**、アセット: `42` → **`40`**（`MaterialSymbols_400Regular.ttf` 967 KB・`Ionicons.ttf` 390 KB が完全消滅、**-1.36 MB**）、Hermes `.hbc`: `5,979,414 B`（約 5.70 MiB） |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | プロダクション・テスト全ファイル 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 7 warnings）** | 既存警告 7 件のみ・新規警告 0 件 |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（191/191 suites）** | `1374 passed, 2 skipped, 1376 total`（`node_modules` から両パッケージ除去後に再検証。`trendFilter.test.ts` 月末・うるう年・年跨ぎテスト追加、`jest.setup.js`・関連テスト群から旧 `@expo/vector-icons` モックを削除） |

---

## Stage 4-B 実施記録（2026-12-23 完了）

### 変更サマリー

| 項目 | 主な変更ファイル・実施内容 |
| --- | --- |
| **T1-13（`inlineRequires: true`）** | `metro.config.js` の `transformer.getTransformOptions` をデフォルト設定を継承しつつラップし、`experimentalImportSupport: true` + `inlineRequires: true` を有効化 |
| **T3-5（Phase B 漏れ依存・設定整理）** | `babel.config.js`（廃止済み `unstable_transformImportMeta` 削除）、`metro.config.js`（`sourceExts` 重複 `"mjs"`/`"cjs"` 削除＋`blockList` へ `__tests__`/`__mocks__`/`docs`/`local_build` 追加）、`app.json`（`expo-sqlite` `enableFTS: false`）、`package.json` / `package-lock.json`（`@react-navigation/bottom-tabs`・`@react-navigation/native`・`@testing-library/react`・`@testing-library/dom` 削除、`babel-preset-expo` を `devDependencies` 移動、`reset-project` スクリプト削除、`removed 18 packages`）、`jest.setup.js`・テスト 17 ファイル（`expo-router/react-navigation` および `@testing-library/react-native` 統一） |
| **T3-1（`preview` 実験的 Tree Shaking）** | `eas.json` の `build.preview.env` に `EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: "1"`・`EXPO_UNSTABLE_TREE_SHAKING: "1"` を追加（`production` は実機全機能回帰テスト後に展開） |

### 実測検証結果（Stage 4-B 全体検証）

| 検証項目 | 結果 | 詳細・内訳 |
| --- | --- | --- |
| Android バンドル実測（通常 + `inlineRequires: true`） | **PASS** | `2,454 modules` / `40 assets` / Hermes `.hbc`: `6,062,304 B`（約 5.78 MiB） |
| Android バンドル実測（`preview` Tree Shaking 有効） | **追加削減確認** | `2,459 modules` / `40 assets` / Hermes `.hbc`: **`5,848,443 B`**（約 5.58 MiB、通常比 **-208.8 KB**、Stage 4-A 比 **-127.9 KB**） |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | プロダクション・テスト全ファイル 0 errors |
| Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 7 warnings）** | 既存警告 7 件のみ・新規警告 0 件 |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（191/191 suites）** | `1374 passed, 2 skipped, 1376 total`（不要依存 18 パッケージ除去後に再検証） |

---

## Stage 4 最終検証記録（2026-12-24 実施）

### ベースライン同条件バンドル比較（`--platform android --no-bytecode --dump-sourcemap --clear`）

| 計測条件 | モジュール数 | 縮小後 JS サイズ | ベースライン比 | アセット数 / 合計サイズ | React Compiler |
| --- | ---: | ---: | ---: | --- | --- |
| ベースライン（Phase A 完了後） | `4,259` | `5,646,463 B`（5.38 MiB） | — | `42`（`MaterialSymbols` 967 KB + `Ionicons` 390 KB 含む） | 有効（17 active bailout） |
| Stage 4 完了後（通常 + `inlineRequires: true`） | `2,458` | **`4,030,881 B`**（3.84 MiB） | **`-1,615,582 B`（-28.6%） / `-1,801 mods`（-42.3%）** | `40` / `1,387,080 B`（1.32 MiB） | `enabled` |
| Stage 4 完了後（`preview` Tree Shaking 有効） | `2,463` | **`3,911,407 B`**（3.73 MiB） | **`-1,735,056 B`（-30.7%） / `-1,796 mods`（-42.2%）** | `40` / `1,387,080 B`（1.32 MiB） | `enabled` |

- Tree Shaking なし → ありの差分: `-119,474 B`（`-116.7 KiB`）。なお Hermes `.hbc` での Stage 4-B 実測は通常 `6,062,304 B` → `preview` Tree Shaking 有効 `5,848,443 B`（`-208.8 KiB`）。
- ※エクスポート先はリポジトリ外の一時ディレクトリに出力し、ワークツリーへの生成物混入なし。

### 環境・品質・Prebuild 検証結果

| 検証項目 | 結果 | 詳細・備考 |
| --- | --- | --- |
| `npx expo-doctor` | **PASS** | `21/21 checks passed. No issues detected!` |
| `npx expo prebuild --platform android --no-install` | **PASS** | `android/` を再生成。`android/gradle.properties` の `expo.sqlite.enableFTS=false` および `android/app/src/main/AndroidManifest.xml` の `android:allowBackup="false"`（旧生成物では `true`）の反映を確認 |
| `android/` 補足確認（Phase B 未実施項目） | 確認済み | `expo-build-properties` は未導入のため `expo.gif.enabled=true`・`expo.webp.enabled=true`・`reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`・R8 無効は既定値のまま（`docs/phase-b-optimization-plan.md` Step 2 の対象） |
| 型チェック (`npx tsc --noEmit`) | **PASS（0 errors）** | エラー 0 件 |
| Lint (`npm run lint` / `npx eslint . --ext .js,.jsx,.ts,.tsx`) | **PASS（0 errors, 0 warnings）** | 最新コミット `437b842` 以降、残存警告 0 件 |
| 単体テスト (`npm test -- --watchAll=false`) | **PASS（194/194 suites）** | `1,438 passed, 2 skipped, 1,440 total`（2026-12-28 事後ハードニング修正後） |
| 実機スモークテスト | **未実施（実機未接続）** | `adb devices` が空（AVD `Pixel_9_Pro` は存在）。実機接続後に `preview` APK をビルドし、起動・認証・再生/BG/歌詞/キャッシュ・オフライン DL/キャンセル/削除・Spotlights/OnRepeat・画面消灯確認を実施予定 |

---

## 事後監査・ハードニング修正記録（2026-12-28 実施）

Stage 4 完了後の独立コード監査で、計画書の完了記載と実コードの差異・データ整合性リスクが確認されたため、以下を追加修正した。

| 項目 | 変更内容・根拠 |
| --- | --- |
| **T1-3（ネイティブ ready 待機）** | `scripts/apply-rntp-player-ready-patch.js` を追加し、`@rntp/player` を `5.7.0` に固定。Android `TrackPlayerModule.kt` の `setupPlayer()` で `MediaController` 接続完了後に専用イベント `event.player-ready` を JS へ直接 emit するよう patch（`postinstall` で自動適用、`preandroid` で適用チェック）。`services/PlayerService.ts` の `waitForNativePlayerReady()` が Android のみ同イベントを待機し、タイムアウト時は警告してベストエフォート続行（未パッチ環境でも再生不能にしない）。iOS は従来どおり即時完了。 |
| **T2-1 / T2-2（ページ取得・自動同期整合）** | `lib/utils/fetchAllRows.ts` を追加し、`useSyncSongs` / `useSyncSpotlights` / `useSyncLikedSongs` / `useSyncPlaylists`（プレイリスト本体と `playlist_songs` を分離取得）を `.range()` ページ取得へ変更。サーバー `max-rows` がページサイズ未満でも取得済み件数だけ offset を進め、空ページまで取得する。ページ上限超過・null data は例外にして差分削除を防止。`AbortSignal` を `useSyncBase` から全同期フック・ページ取得・DB 書き込み前へ伝播し、アカウント切替/キャンセル後の旧クエリが SQLite を更新しないよう修正。`SyncProvider.tsx` は `refetch()` の fulfilled 内 error/skipped/pending/paused を `didSyncSucceed()` で失敗判定し、手動 `triggerSync` が予約済み周辺同期タイマーをキャンセルするよう修正。 |
| **T2-4（同期 getter のレンダー外化・キュー復元）** | `QueueState` に `activeIndex` を追加し、キュー構築・シャッフル・追加・`MediaItemTransition` で JS 側ストアを更新（負値・非整数は `null` に正規化）。`NextSong.tsx` はレンダー内で `TrackPlayer.getActiveMediaItemIndex()` を呼ばずストア参照へ変更し、`TrackPlayer.getQueue()` 残存フォールバックも撤去。`useActiveTrackSync` がトラック変更時に index を同期し、JS リロード/Fast Refresh で JS キューが空の場合はネイティブキューのみ effect 内で 1 回 hydrate して復元。`removeUpcomingTracks` も不正 index で全キューを消さないようガード。 |
| **T2-7 / T2-13（キャッシュ再取得）** | SQLite ローカルファーストの各フック（`useGetLocalSongById` / `useLikeStatus` / `usePlaylistStatus` / 一覧系・DL 系）に `refetchOnMount: "always"` を設定し、グローバル `refetchOnMount: false` 下でも再マウント時に最新 SQLite を読むよう修正。`useSyncSongs` の無効化対象に単曲歌詞キー `[CACHED_QUERIES.song, "local"]` を追加し、同期前の `null` キャッシュ滞留を解消。 |
| **T2-5（GC・削除競合）** | `OfflineStorageService.cleanupOrphanedFiles()` の並行呼び出しを単一 Promise に集約し、実行中の再呼び出しは完了後にもう一度走査。DB 読み取り前に進行中ダウンロード ID を固定して保護パスへ含め、スナップショット競合による誤削除を防止。GC/全削除中は新規 `downloadSong()` を待機させ、削除中 ID は配列管理で同一曲の再ダウンロードを削除完了まで待機。`clearAllDownloads()` も単一実行に集約。`useBulkDownload` はキャンセル済み旧 run の GC をスキップし、`AppInitializerProvider` が起動 3 秒後に孤立ファイル GC を実行する。 |
| **テスト実行環境** | `scripts/run-jest.js` を追加して `npm test` が常に `NODE_ENV=test` で Jest を起動するよう修正（シェルの `NODE_ENV=production` に影響されない）。 |

### 再検証結果（2026-12-28）

- 型チェック (`npx tsc --noEmit`): **PASS（0 errors）**
- Lint (`npx eslint . --ext .js,.jsx,.ts,.tsx`): **PASS（0 errors, 0 warnings）**
- 単体テスト (`npm test -- --watchAll=false`): **PASS（194/194 suites, 1,438 passed, 2 skipped, 1,440 total）**
- `npx expo-doctor`: **PASS（21/21 checks passed）**
- Android JS エクスポート (`npx expo export --platform android --no-bytecode`): **PASS（2,459 modules / 40 assets）**
- Android ネイティブパッチは `postinstall` で冪等適用し、`node scripts/apply-rntp-player-ready-patch.js --check` で適用済みを確認。

### 既知の残余リスク（実機・実環境確認待ち）

- **Android APK 実ビルド / 実機スモーク**: 専用 ready イベント、コールドスタート直後再生、画面消灯/BG 復帰、MediaCodec、iOS 即時解決は APK 再ビルド後に実機確認する。
- **Supabase 実データでの offset pagination**: ページ取得中にリモート行が追加・削除されると境界で欠落/重複し得る。大量データで実測し、必要なら `(created_at, id)` の keyset 取得へ移行する。
- **オフライン実 FS**: 起動 3 秒後 GC と DL/削除/全削除の同時操作、多数ファイル時の負荷は実機で確認する。
- **`refetchOnMount: "always"` の負荷**: 行単位の Like/Download フックがスクロール中に SQLite を再読するため、実機で frame drop がないか確認する。
