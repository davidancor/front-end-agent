// node check.js
// Prints one PASS or FAIL line per check and exits 1 on any failure. release.js runs this first.
const path = require("path");
const skills = require("./lib/checks/skills");
const runtime = require("./lib/checks/runtime");

const CHECKS = [["fixture", runtime.fixture], ["unit-gates", runtime.unitGates], ...skills, ["own-driver", runtime.ownDriver], ["no-data", runtime.noData], ["board-row", runtime.boardRow]];

async function main() {
  const ctx = { cleanups: [] };
  const plugin = path.resolve(__dirname, "..");
  let failed = 0;
  try {
    for (const [name, check] of CHECKS) {
      try {
        await check(plugin, ctx);
        console.log(`PASS ${name}`);
      } catch (e) {
        failed += 1;
        console.log(`FAIL ${name}: ${String(e.message).replace(/\s*\n\s*/g, " | ")}`);
      }
    }
  } finally {
    ctx.cleanups.forEach((cleanup) => cleanup());
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.log(`FAIL check run: ${e.message}`);
  process.exitCode = 1;
});
