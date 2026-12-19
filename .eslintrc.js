const path = require("path");

// https://docs.expo.dev/guides/using-eslint/
module.exports = {
  extends: "expo",
  ignorePatterns: ["/dist/*", "__tests__/**/*", "__mocks__/**/*"],
  env: {
    jest: true,
    node: true,
  },
  globals: {
    setTimeout: true,
    clearTimeout: true,
  },
  plugins: ["unused-imports"],
  rules: {
    "@typescript-eslint/no-unused-vars": "off", // unused-importsと競合するため無効化
    "unused-imports/no-unused-imports": "warn",
    "unused-imports/no-unused-vars": [
      "warn",
      {
        vars: "all",
        varsIgnorePattern: "^_",
        args: "after-used",
        argsIgnorePattern: "^_",
      },
    ],
    // TypeScriptが解決をチェックするため、ESLint側での重複チェックを無効にして高速化・安定化
    "import/no-unresolved": "off",
    "react-hooks/exhaustive-deps": "warn",
    // react-hooks/refs は extends: "expo" 既定の "error" をそのまま適用（全ファイル違反 0 件）
    // react-hooks/immutability / set-state-in-effect は既存残存箇所があるため段階的に "warn" へ復帰
    // （残存: immutability=未使用 GenreCard.tsx 6件, set-state-in-effect=NextSong.tsx / AddPlaylist.tsx 計2件）
    "react-hooks/immutability": "warn",
    "react-hooks/set-state-in-effect": "warn",
    "react/display-name": "off", // テストなどで無名コンポーネントを使う場合にうるさいため
  },
  settings: {
    "import/resolver": {
      typescript: {
        alwaysTryTypes: true,
        project: path.resolve(__dirname, "tsconfig.json"),
      },
    },
  },
};
