# Phase B 最適化計画（badwave-mobile）

- 作成日: 2026-12-09
- 対象リポジトリ: `badwave-mobile`（Expo SDK 57 / React Native 0.86.3）
- 前提: **Phase A（JS・アセット中心 / ネイティブ再ビルド不要）は完了済み**

## 背景と位置づけ

Phase A ではネイティブ再ビルドを伴わない以下の最適化を実施し、型チェック・Lint・全 174 テストスイート・Android バンドル出力の実測まで完了した。

- ジャンル画像 8 枚の圧縮版統一: `12,114,775 B`（11.55 MiB）→ `1,061,604 B`（1.01 MiB）（-10.54 MiB）
- 未使用テンプレートアセット 5 ファイル削除（`SpaceMono-Regular.ttf`, `react-logo*.png`, `partial-react-logo.png`）
- Google Fonts（`bodoni-moda` / `jost`）のサブパス import 化: 30 ファイル（1.79 MiB）→ 5 ファイル（計約 304 KB）
- `MaterialCommunityIcons` の `lucide-react-native` 置換および `@expo/vector-icons/Ionicons` サブパス import 統一（未使用 18 アイコンフォントを除外し `Ionicons.ttf` のみに削減）
- `usePlayControls` / `OnRepeat` / `lyric.tsx` / `MiniPlayer` / `Player` の再レンダリング・ポーリング・不要な `VideoPlayer` 生成の削減
- FlashList v2 リサイクリング修正（`ForYouBoard` の `key` 削除、`TrendBoard` / `PlaylistBoard` の `recyclingKey` 追加）
- `QueryProvider` の SQLite `VACUUM;` 7 日間引き＆タイマークリーンアップ、`_layout.tsx` のプロバイダー順序修正（`AppInitializerProvider` を `SyncProvider` の外側に配置）
- Phase A 後の `npx expo export --platform android` 実測: 出力 44 ファイル合計 `10,814,708 B`（10.31 MiB）、Hermes バンドル `8,068,523 B`（7.69 MiB / CLI 表示 `8.1MB`）

本ドキュメントは、**ネイティブ依存の削除・Gradle / R8 ビルド設定変更・Prebuild 再生成・実機リリースビルド検証**を伴う **Phase B** の作業計画をまとめたものである。

---

## Step 1: 未使用・重複パッケージの整理（`package.json`）

ネイティブ自動リンク対象を含む未使用依存を削減し、APK/AAB 内の `.so`・DEX サイズ、ビルド時間、依存ツリーを削減する。

### 1-1. 削除候補（アプリ実コード参照ゼロ・他パッケージからの依存ゼロを確認済み）

| パッケージ名 | 種別 | 根拠・併せて行う整理 |
| --- | --- | --- |
| `@react-native-async-storage/async-storage` | ネイティブ自動リンク対象 | MMKV へ移行済み。削除時に `__mocks__/@react-native-async-storage/async-storage.ts` も削除する。 |
| `@tanstack/query-async-storage-persister` | JS 依存 | 現在は `@tanstack/query-sync-storage-persister`（`mmkvSyncAdapter`）を使用。 |
| `expo-haptics` | ネイティブ自動リンク対象 | アプリ本体で未使用。テスト 4 件（`HeroBoard.test.tsx`, `AddPlaylist.test.tsx`, `CreatePlaylist.test.tsx`, `PlaylistOptionsMenu.test.tsx`）の `jest.mock("expo-haptics", ...)` も整理する。 |
| `expo-navigation-bar` | ネイティブ自動リンク対象 | アプリコード・設定ファイルともに参照ゼロ。 |
| `react-content-loader` | JS 依存 | 現在は独自の `SkeletonBox` へ移行済みで参照ゼロ。 |
| `react-native-webview` | ネイティブ自動リンク対象 | 実コード参照ゼロ（`expo` の optional `peerDependencies` のみ）。削除後は `npx expo-doctor` および Prebuild に問題が出ないか確認する。 |

### 1-2. React Compiler 重複ベータ依存の整理

- 削除候補:
  - `babel-plugin-react-compiler`（`^19.0.0-beta-af1b7da-20250417` / 解決版 `19.0.0-beta-ebf51a3-20250411`）
  - `react-compiler-runtime`（`^19.0.0-beta-af1b7da-20250417`）
- 理由:
  - 現在インストールされている `babel-preset-expo@57.0.16` 自体が安定版 `babel-plugin-react-compiler@1.0.0` を内包しており、`target: '19'` 指定で React 19.2.3 組み込みの `react/compiler-runtime` を使用する構成になっているため、トップレベルの古いベータ版は重複している。
- 確認事項:
  - 削除後に `npx expo export --platform android` のログに `React Compiler enabled` が出ること、および全テスト・コンパイルが正常に通ることを確認する。

### 1-3. 維持すべき依存（削除禁止・副作用注意）

- `react-native-svg`: `lucide-react-native` の描画に必須。
- `react-dom` / `react-native-web`: `expo-router` や `@expo/ui` 等の `peerDependencies` 要求を満たすため維持。
- `expo-system-ui`: Expo Router 初期化時のルート UI 背景色連携等の副作用を避けるため維持推奨。

---

## Step 2: `expo-build-properties` による Android リリースビルド最適化

本リポジトリでは `android/` が `.gitignore` に含まれており（CNG / Prebuild 管理）、`android/app/build.gradle` や `android/gradle.properties` を直接編集しても次回 `prebuild` で上書きされる。そのため `expo-build-properties` を導入して `app.json` の `plugins` で宣言的に管理する。

```sh
npx expo install expo-build-properties
```

### 2-1. 低リスク項目（先行適用推奨）

1. **RN 標準 `<Image>` の GIF / WebP デコーダ無効化**
   - 本アプリは画像描画に `expo-image`（Android 側は Glide）のみを使用しており、React Native 標準の `<Image>`（Fresco）を使用していない。
   - `app.json` の `expo-build-properties` で以下を設定し、不要なネイティブデコーダ（Fresco `animated-gif` / `webpsupport`）を除外する:
     ```json
     "android": {
       "gifEnabled": false,
       "webpEnabled": false
     }
     ```
2. **ABI（アーキテクチャ）の絞り込み**
   - 現行のデフォルト設定（`reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`）では、配布用リリース APK にエミュレータ用の `x86` / `x86_64` ネイティブライブラリ（`.so`）まで同梱される（参考: `app-debug.apk` では `lib/x86_64/` 単体で 67.92 MB）。
   - 実機向け APK を配布する場合は `buildArchs` を ARM 系のみ（例: `["arm64-v8a", "armeabi-v7a"]`、または 64bit 専用なら `["arm64-v8a"]`）へ絞る。
   - Google Play ストア配布へ切り替える場合は、`eas.json` の `build.production.android.buildType` を `"apk"` から `"app-bundle"`（AAB）へ変更することを検討する。

### 2-2. 中リスク項目（段階導入・実機リリースビルド検証必須）

1. **R8 コード縮小・難読化＆未使用リソース削除の有効化**
   - `app.json` の `expo-build-properties` に以下を追加する:
     ```json
     "android": {
       "enableMinifyInReleaseBuilds": true,
       "enableShrinkResourcesInReleaseBuilds": true
     }
     ```
   - ネイティブライブラリ・リフレクションとの相性によりリリースビルド限定でクラッシュする恐れがあるため、適用時は必要に応じて `extraProguardRules` を追加し、必ず**リリースビルド実機**で以下を検証する:
     - `@rntp/player`（バックグラウンド再生・メディアサービス・通知 / ロック画面操作）
     - `react-native-mmkv`（JSI バインディング）
     - `@react-native-google-signin/google-signin`（Play Services 認証）
     - `expo-sqlite` / `expo-video` / `react-native-reanimated` / `react-native-gesture-handler`

---

## Step 3: 任意の追加整理（必要に応じて判断）

1. **Google Fonts 5 ウェイトの `expo-font` Config Plugin ネイティブ埋め込み**
   - 現在は `app/_layout.tsx` の `useFonts(...)` で起動時に非同期ロードし、完了まで `SplashScreen` を待機している。
   - `app.json` の `expo-font` プラグイン設定へ 5 つの `.ttf` パスを指定してビルド時にネイティブ埋め込みへ移行すれば、起動時の非同期フォント読み込み待ちを短縮できる（Web 版サポートの要否を踏まえて判断）。
2. **アプリ本体から未参照のコンポーネント整理**
   - 以下のファイルは現在テストコードからのみ参照され、アプリ画面・コンポーネント本体からは使用されていない（削除する場合は対応テストの要否も確認する）：
     - `components/item/GenreCard.tsx`（`HeroBoard.tsx` 内に専用のカード実装があり、こちらからも画像 8 枚が `require` されている）
     - `components/download/DownloadButton.tsx`
     - `components/playlist/DeletePlaylistSongsBtn.tsx`

---

## 補足確認項目（最適化以外の気づき）

- `app.json` の `android.adaptiveIcon.foregroundImage` および `expo-splash-screen.image` が `./assets/images/logo.png` を参照しているが、同ファイルの実サイズは **32×32 px（498 B）** となっている。
- `assets/images/` 内には別途 **1024×1024 px** の `adaptive-icon.png`（17.1 KB）と `icon.png`（21.9 KB）が存在するため、意図的なミニマルアイコンでなければ、実機でアプリアイコンやスプラッシュ画面が粗く引き伸ばされていないか確認し、必要に応じて差し替える。

---

## 実施時の検証チェックリスト

- [ ] 依存整理後: `npx expo-doctor`（全チェックパス）
- [ ] コード・型・単体テスト:
  - `npx tsc --noEmit`（エラー 0 件）
  - `npm run lint` および変更ファイルに対する `npx eslint`（エラー 0 件）
  - `npm test -- --watchAll=false`（全テストスイートパス）
- [ ] ネイティブ設定再生成＆ビルド確認:
  - `npx expo prebuild --clean --platform android` 実行後、生成された `android/gradle.properties` と `android/app/build.gradle` に意図通りの設定（`enableMinifyInReleaseBuilds`, `enableShrinkResourcesInReleaseBuilds`, `expo.gif.enabled`, `expo.webp.enabled`, `reactNativeArchitectures` 等）が反映されているか確認
- [ ] リリースビルド（APK / AAB）のサイズ比較（変更前後のサイズを記録）
- [ ] 実機リリースビルドでのスモークテスト:
  - アプリ初回起動（SplashScreen → フォント表示 → SQLite マイグレーション → 初回同期）
  - Google Sign-In / メールログイン
  - 楽曲再生・バックグラウンド再生・ロック画面コントロール・歌詞同期
  - オフラインダウンロード・オフライン状態での再生・キャッシュ削除
  - Spotlights / OnRepeat の動画＆音声プレビュー再生
