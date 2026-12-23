module.exports = function (api) {
  const isTest = api.env("test");

  const plugins = [["inline-import", { extensions: [".sql"] }]];
  if (!isTest) {
    // Metro バンドル時に lucide-react-native のバレル import を個別アイコンへ変換（T1-12）
    plugins.push(require("./scripts/babel-plugin-lucide-imports"));
  }

  return {
    presets: [["babel-preset-expo", { unstable_transformImportMeta: true }]],
    plugins,
    env: {
      production: {
        // 本番ビルドでは console.log/info/debug を除去してブリッジ負荷を削減
        // (error/warn は本番診断用に残す)
        plugins: [["transform-remove-console", { exclude: ["error", "warn"] }]],
      },
    },
  };
};
