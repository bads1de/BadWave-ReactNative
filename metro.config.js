const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

config.resolver.sourceExts.push("mjs", "cjs", "sql");

const MATERIAL_SYMBOLS_STUB = path.resolve(
  __dirname,
  "lib/stubs/materialSymbolsStub.js",
);

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // expo-router 内部参照で強制同梱される未使用 MaterialSymbols フォント（967 KB）を除外（T2-12）
  if (moduleName.startsWith("@expo-google-fonts/material-symbols/")) {
    return {
      filePath: MATERIAL_SYMBOLS_STUB,
      type: "sourceFile",
    };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
