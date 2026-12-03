// Checks that run code: the fixture test, the plugin's own driver, and the map page on a fixture run.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const H = require("../../tests/harness");

const SCRIPTS = path.join(__dirname, "..", "..");
const FIXTURE_FUNNELS = path.dirname(H.funnel("fixture"));
const FIXTURE_STAGE_DATA = path.join(SCRIPTS, "tests", "fixture", "stage-data.json");

async function fixture() {
  const run = await H.runScript("tests/run-fixture.js", []);
  if (run.code === 0) return;
  const bad = run.stdout.split("\n").find((l) => !l.startsWith("PASS") && l.trim()) || run.stderr.trim().split("\n")[0] || `exit ${run.code}`;
  throw new Error(`tests/run-fixture.js exited ${run.code}: ${bad}`);
}

function ownDriver() {
  require.resolve("playwright-core", { paths: [SCRIPTS] });
}

// One real run of the fixture funnel, shared by the two map page checks and removed when check.js ends.
function fixtureRun(_P, ctx) {
  ctx.run ||= (async () => {
    const work = H.makeWorkDir();
    ctx.cleanups.push(() => fs.rmSync(work, { recursive: true, force: true }));
    const { server, base } = await H.startServer();
    try {
      const args = [H.funnel("fixture"), "--base", base, "--out", work, "--driver", "playwright", "--sizes", "phone,desktop", "--themes", "dark", "--block-analytics", "on"];
      const run = await H.runExperience(args);
      if (!run.line) throw new Error(`the fixture run exited ${run.code}: ${run.stderr.trim().split("\n")[0]}`);
      return run.line.run_dir;
    } finally {
      server.close();
    }
  })();
  return ctx.run;
}

function mapPage(runDir) {
  execFileSync(process.execPath, [path.join(SCRIPTS, "map-page.js"), runDir, "--funnels", FIXTURE_FUNNELS], { stdio: "pipe" });
  return fs.readFileSync(path.join(runDir, "journey.html"), "utf8");
}

async function noData(P, ctx) {
  const runDir = await fixtureRun(P, ctx);
  fs.rmSync(path.join(runDir, "stage-data.json"), { force: true });
  if (!mapPage(runDir).includes("no visitor data")) throw new Error('the map page of a run with no stage-data.json lacks "no visitor data"');
}

async function boardRow(P, ctx) {
  const runDir = await fixtureRun(P, ctx);
  fs.copyFileSync(FIXTURE_STAGE_DATA, path.join(runDir, "stage-data.json"));
  const cards = mapPage(runDir).split("<div class='stage'>").slice(1).map((c) => c.split("<div class='arrow'>")[0].split("<div class='walk'>")[0]);
  if (!cards.some((card) => card.includes("64 <small>visits</small>") && card.includes("4 taps"))) throw new Error("no step card holds both a visitor count (64 visits) and an effort number (4 taps)");
}

module.exports = { fixture, ownDriver, noData, boardRow };
