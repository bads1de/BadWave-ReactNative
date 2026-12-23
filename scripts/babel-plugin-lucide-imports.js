const fs = require("fs");
const path = require("path");

let cachedIconMap = null;

/**
 * lucide-react-native の実 ESM バレルから全アイコン・エイリアス（Home -> icons/house 等）の
 * 正確なファイルマッピングを構築する。
 */
function getLucideIconMap() {
  if (cachedIconMap) {
    return cachedIconMap;
  }

  const map = new Map();
  const entryPath = path.resolve(
    __dirname,
    "../node_modules/lucide-react-native/dist/esm/lucide-react-native.js",
  );

  if (!fs.existsSync(entryPath)) {
    cachedIconMap = map;
    return map;
  }

  const content = fs.readFileSync(entryPath, "utf8");
  const exportLineRegex =
    /export\s*\{([^}]+)\}\s*from\s*['"](\.\/icons\/[^'"]+)['"]/g;
  const specifierRegex = /default\s+as\s+([A-Za-z0-9_$]+)/g;

  let lineMatch;
  while ((lineMatch = exportLineRegex.exec(content)) !== null) {
    const specifiersBlock = lineMatch[1];
    const relPath = lineMatch[2].replace(/^\.\//, "");
    const targetImport = `lucide-react-native/dist/esm/${relPath}`;

    let specMatch;
    while ((specMatch = specifierRegex.exec(specifiersBlock)) !== null) {
      map.set(specMatch[1], targetImport);
    }
  }

  cachedIconMap = map;
  return map;
}

/**
 * `import { Home, Play } from "lucide-react-native"` を
 * 個別アイコン import へ変換し、Metro バンドルから未使用アイコン（約 1.18 MB）を排除する。
 */
module.exports = function babelPluginLucideImports({ types: t }) {
  const iconMap = getLucideIconMap();

  return {
    name: "babel-plugin-lucide-imports",
    visitor: {
      ImportDeclaration(nodePath) {
        const { node } = nodePath;
        if (
          node.source.value !== "lucide-react-native" ||
          node.importKind === "type" ||
          iconMap.size === 0
        ) {
          return;
        }

        const replacementImports = [];
        const remainingSpecifiers = [];

        for (const specifier of node.specifiers) {
          if (
            t.isImportSpecifier(specifier) &&
            specifier.importKind !== "type" &&
            t.isIdentifier(specifier.imported)
          ) {
            const targetPath = iconMap.get(specifier.imported.name);
            if (targetPath) {
              replacementImports.push(
                t.importDeclaration(
                  [t.importDefaultSpecifier(specifier.local)],
                  t.stringLiteral(targetPath),
                ),
              );
              continue;
            }
          }
          remainingSpecifiers.push(specifier);
        }

        if (replacementImports.length === 0) {
          return;
        }

        if (remainingSpecifiers.length > 0) {
          replacementImports.push(
            t.importDeclaration(remainingSpecifiers, node.source),
          );
        }

        nodePath.replaceWithMultiple(replacementImports);
      },
    },
  };
};
