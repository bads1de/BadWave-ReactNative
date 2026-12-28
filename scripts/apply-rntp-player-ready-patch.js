const fs = require("fs");
const path = require("path");

const PATCH_MARKER = "badwave-rntp-player-ready-v2";
const LEGACY_MARKER = "badwave-rntp-player-ready-patch";
const checkOnly = process.argv.includes("--check");
const targetPath = path.resolve(
  __dirname,
  "../node_modules/@rntp/player/android/src/main/java/com/doublesymmetry/trackplayer/TrackPlayerModule.kt",
);

if (!fs.existsSync(targetPath)) {
  throw new Error(`@rntp/player Android TrackPlayerModule.kt not found: ${targetPath}`);
}

let content = fs.readFileSync(targetPath, "utf8");
if (content.includes(PATCH_MARKER)) {
  if (checkOnly) {
    console.log("@rntp/player Android player-ready patch is applied.");
  }
  process.exit(0);
}

const eol = content.includes("\r\n") ? "\r\n" : "\n";
const legacyBlock = [
  "",
  `          // ${LEGACY_MARKER}: notify JS after MediaController is connected`,
  "          context.emitEvent(QueueChangedEvent())",
].join(eol);
if (content.includes(legacyBlock)) {
  content = content.replace(legacyBlock, "");
}

const anchor = [
  "          controller.set(mc)",
  "          mc.sendCustomCommand(",
  "            SessionCommand(TrackPlayerPlaybackService.COMMAND_UPDATE_BROWSE_TREE, Bundle.EMPTY),",
  "            Bundle.EMPTY",
  "          )",
].join(eol);

if (!content.includes(anchor)) {
  throw new Error(
    "@rntp/player TrackPlayerModule.kt setupPlayer block changed; update scripts/apply-rntp-player-ready-patch.js",
  );
}

if (checkOnly) {
  console.error(
    "@rntp/player Android player-ready patch is NOT applied. Run `npm install` (postinstall) before building Android.",
  );
  process.exit(1);
}

const replacement = [
  anchor,
  "",
  `          // ${PATCH_MARKER}: emit dedicated event directly to JS after MediaController connects`,
  "          context.getJSModule(",
  "            com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java",
  '          ).emit("event.player-ready", Arguments.createMap())',
].join(eol);
fs.writeFileSync(targetPath, content.replace(anchor, replacement), "utf8");
console.log("Applied @rntp/player Android player-ready patch (v2).");
