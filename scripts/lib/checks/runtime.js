// Checks that run code: the fixture test, the plugin's own driver, and the map page on a fixture run.
const fs = require("fs");
const path = require("path");
const { execFileSync, spawn } = require("child_process");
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

function runNodeTest(files) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 600000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

async function unitGates() {
  const testsDir = path.join(SCRIPTS, "tests");
  const testFiles = fs.readdirSync(testsDir)
    .filter((f) => f.endsWith(".test.js") || f === "authenticated-checks.js")
    .sort()
    .map((f) => path.join(testsDir, f));
  const nodeTest = await runNodeTest(testFiles);
  if (nodeTest.code !== 0) {
    const lines = `${nodeTest.stdout}\n${nodeTest.stderr}`.split("\n").map((l) => l.trim()).filter(Boolean);
    const bad = lines.find((l) => /^(?:not ok|✖|FAIL)|AssertionError|Error:/i.test(l)) || lines[0] || `exit ${nodeTest.code}`;
    throw new Error(`node --test exited ${nodeTest.code}: ${bad}`);
  }
  const cohort = await H.runScript("tests/cohort-checks.js", []);
  if (cohort.code !== 0) {
    const bad = `${cohort.stderr}\n${cohort.stdout}`.split("\n").map((l) => l.trim()).find(Boolean) || `exit ${cohort.code}`;
    throw new Error(`tests/cohort-checks.js exited ${cohort.code}: ${bad}`);
  }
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
      if (run.code !== 0 || !run.line) throw new Error(`the fixture run exited ${run.code}: ${run.problem || run.stderr.trim().split("\n")[0]}`);
      if (!run.ledger.experiences.length) throw new Error("the fixture run recorded no walks");
      return run.line.run_dir;
    } finally {
      server.close();
    }
  })();
  return ctx.run;
}

function stageCards(runDir) {
  execFileSync(process.execPath, [path.join(SCRIPTS, "map-page.js"), runDir, "--funnels", FIXTURE_FUNNELS], { stdio: "pipe" });
  const html = fs.readFileSync(path.join(runDir, "journey.html"), "utf8");
  return html.split("<div class='stage'>").slice(1).map((c) => c.split("<div class='arrow'>")[0].split("<div class='walk'>")[0]);
}

async function noData(P, ctx) {
  const runDir = await fixtureRun(P, ctx);
  fs.rmSync(path.join(runDir, "stage-data.json"), { force: true });
  const cards = stageCards(runDir);
  if (!cards.length || !cards.every((c) => c.includes(">no visitor data<"))) throw new Error('expected "no visitor data" on every stage card without stage-data.json');
}

async function boardRow(P, ctx) {
  const runDir = await fixtureRun(P, ctx);
  fs.copyFileSync(FIXTURE_STAGE_DATA, path.join(runDir, "stage-data.json"));
  const cards = stageCards(runDir);
  if (!cards.some((card) => card.includes("64 <small>visits</small>") && card.includes("5 taps"))) throw new Error("no step card holds both a visitor count (64 visits) and an effort number (5 taps)");
}

module.exports = { fixture, unitGates, ownDriver, noData, boardRow };
