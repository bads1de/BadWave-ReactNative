const { spawnSync } = require("child_process");
const path = require("path");

const jestBin = path.resolve(__dirname, "../node_modules/jest/bin/jest.js");
const result = spawnSync(process.execPath, [jestBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "test",
  },
});

if (result.error) {
  throw result.error;
}
process.exit(result.status ?? 1);
