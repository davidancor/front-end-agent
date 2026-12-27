// node tests/run-fixture.js
// Serves the fixture site, runs the runner and shot.js against it, and prints one PASS or FAIL line per check.
// Every runner call passes --block-analytics on, so the fixture's tag manager request never leaves this machine.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const H = require("./harness");
const { EXPECTATIONS, entriesOf, verifySweep, verifySweepTaps, verifySweepSkips, verifySweepOnePage, verifyNoSweep, verifyMoveRows, verifyLastScreenTaps } = require("./expectations");
const { FILES, runDriver, runExtras } = require("./runs");
const ST = require("./site-tokens-checks");
const { shouldBlock } = require("../lib/browser");
const M = require("./map-checks");
const Contracts = require("./contract-checks");
const SM = require("./site-map-checks");
const { collectRefusals, verifyRefusals } = require("./pass-checks");
const { EventEmitter } = require("events");
const { wrapPage } = require("../lib/driver/page");
const { createEvents } = require("../lib/driver/events");

const DRIVERS = ["playwright", "puppeteer"];

// A page whose document answers 404 while its first-paint capture is refused every time it is asked for.
function refusedPaintError() {
  const url = "http://localhost/gone";
  const frame = {};
  const answer = { status: () => 404, url: () => url, request: () => ({ isNavigationRequest: () => true }), frame: () => frame };
  let finishNavigation;
  const raw = Object.assign(new EventEmitter(), {
    mainFrame: () => frame,
    url: () => url,
    goto: () => new Promise((resolve) => { finishNavigation = resolve; }),
    evaluate: async () => ({ url, fp_ms: 12, fcp_ms: 16 }),
    screenshot: async () => {
      finishNavigation(answer);
      throw new Error("Unable to capture screenshot");
    },
  });
  const page = wrapPage(raw, createEvents(), { waitIdle: async () => {} });
  return page.goto(url, { paintShot: "first-paint.png" }).then(() => "", (e) => e.message);
}

// Files that run in a group share one ledger, so each check sees only the walks of its own file.
function viewOf(group, name) {
  return { ...group, ledger: { ...group.ledger, experiences: group.ledger.experiences.filter((e) => e.name === name) } };
}

function verifyFile(runs, driver, name) {
  const spec = EXPECTATIONS[name];
  const source = runs[driver][spec.group || name];
  assert.ok(!source.problem, source.problem);
  if (!spec.group) {
    assert.strictEqual(source.code, spec.code, `exit code, stderr: ${source.stderr.trim().slice(0, 300)}`);
    return spec.verify(source, source.out);
  }
  assert.ok(source.ledger, `the ${spec.group} group did not finish, exit ${source.code}: ${source.stderr.trim().slice(0, 300)}`);
  const view = viewOf(source, name);
  assert.ok(entriesOf(view).length > 0, `no walks of ${name} in the ${spec.group} group`);
  return spec.verify(view, source.out);
}

function verifyGroups(runs, driver) {
  const { green, red } = runs[driver];
  assert.ok(green.ledger && red.ledger, "both groups finished");
  const g = green.ledger.result;
  assert.strictEqual(green.code, 0, "the green group exits 0, though it holds a proposed file that drifts");
  assert.deepStrictEqual([g.ok, g.drifted, g.over_baseline], [true, 0, 0]);
  assert.strictEqual(g.proposed_issues, 4, "the proposed drift is reported, once per walk");
  const r = red.ledger.result;
  assert.strictEqual(red.code, 1, "the red group exits 1");
  assert.deepStrictEqual([r.ok, r.drifted, r.over_baseline, r.proposed_issues], [false, 4, 4, 0]);
}

function verifyLaunches(runs, extras) {
  const all = [...DRIVERS.flatMap((d) => [runs[d].green, runs[d].red]), extras.funnel, extras.stage, extras.proposedFunnel];
  all.forEach((run) => assert.strictEqual(run.ledger.driver.launches, 1, `launches ${run.ledger.driver.launches}`));
  assert.strictEqual(new Set(entriesOf(extras.funnel).map((e) => e.name)).size, 3, "the funnel run walked three experiences");
  assert.strictEqual(extras.funnel.ledger.driver.launches, 1, "three experiences, one launch");
}

function verifyTotalsMatch(runs) {
  const [a, b] = DRIVERS.map((d) => entriesOf(viewOf(runs[d].green, "own-weight")));
  assert.strictEqual(a.length, b.length, "same number of walks");
  a.forEach((x, i) => {
    const y = b[i];
    const where = `${x.size}-${x.theme}`;
    assert.deepStrictEqual([x.size, x.theme], [y.size, y.theme], "same walk order");
    assert.strictEqual(x.totals.clicks, y.totals.clicks, `${where} clicks`);
    assert.strictEqual(x.totals.keys, y.totals.keys, `${where} keys`);
    assert.ok(Math.abs(x.totals.scroll_px - y.totals.scroll_px) <= 2, `${where} scroll_px ${x.totals.scroll_px} vs ${y.totals.scroll_px}`);
  });
}

function verifyPolicy() {
  assert.strictEqual(shouldBlock("http://127.0.0.1:3000", "auto"), false, "127.0.0.1 is not blocked");
  assert.strictEqual(shouldBlock("http://localhost:3000", "auto"), false, "localhost is not blocked");
  assert.strictEqual(shouldBlock("https://example.com", "auto"), true, "other hosts are blocked");
  assert.strictEqual(shouldBlock("http://127.0.0.1:3000", "on"), true, "on blocks everywhere");
  assert.strictEqual(shouldBlock("https://example.com", "off"), false, "off blocks nowhere");
}

function verifyFunnel({ funnel }) {
  assert.ok(!funnel.problem, funnel.problem);
  assert.strictEqual(funnel.code, 0, `exit code, stderr: ${funnel.stderr.trim().slice(0, 300)}`);
  assert.deepStrictEqual([...new Set(entriesOf(funnel).map((e) => e.name))].sort(), ["cases", "empty-weight", "own-weight"]);
}

function verifyStage({ stage, unknownStage }) {
  assert.ok(!stage.problem, stage.problem);
  assert.strictEqual(stage.code, 0, `exit code, stderr: ${stage.stderr.trim().slice(0, 300)}`);
  assert.deepStrictEqual([...new Set(entriesOf(stage).map((e) => e.name))].sort(), ["cases", "empty-weight"], "only the experiences of the enter stage");
  assert.strictEqual(unknownStage.code, 2, "an unknown stage id exits 2");
  assert.ok(unknownStage.stderr.includes("arrive") && unknownStage.stderr.includes("enter"), `the message lists the valid ids: ${unknownStage.stderr.trim()}`);
}

function verifyFunnelStatus({ proposedFunnel, badStatus }) {
  assert.ok(!proposedFunnel.problem, proposedFunnel.problem);
  assert.strictEqual(proposedFunnel.code, 0, `a proposed funnel runs, stderr: ${proposedFunnel.stderr.trim().slice(0, 300)}`);
  assert.deepStrictEqual([...new Set(entriesOf(proposedFunnel).map((e) => e.name))], ["empty-weight"]);
  assert.strictEqual(badStatus.code, 2, "an invalid funnel status exits 2");
  assert.ok(badStatus.stderr.includes("bad-status.json") && badStatus.stderr.includes("status"), `the message names the file and the field: ${badStatus.stderr.trim()}`);
}

// A stage lists exact pages. A partial pattern such as /tools/* once counted every tools page as the calculator.
function verifyStagePaths() {
  const { loadInput } = require("../lib/load");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "front-end-paths-"));
  const write = (name, stage) => {
    const file = path.join(dir, `${name}.json`);
    fs.writeFileSync(file, JSON.stringify({ schema_version: 1, name, goal: "Paths check", surface: "website", stages: [{ id: "arrive", experiences: ["x"], ...stage }] }));
    return loadInput(file).problems.join(" ");
  };
  try {
    assert.ok(write("glob", { paths: ["/tools/*"] }).includes("paths"), "a partial pattern is refused");
    assert.ok(write("missing", {}).includes("paths"), "a stage with no paths is refused");
    assert.ok(write("old", { path: "/" }).length > 0, "the old single path is refused");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function verifyEmptyStage({ proposedFunnel, emptyStage }) {
  assert.strictEqual(proposedFunnel.code, 0, "a funnel with an empty stage still walks its other stages");
  assert.strictEqual(emptyStage.code, 2, "--stage on a stage with no experiences exits 2");
  assert.ok(emptyStage.stderr.includes("submit") && emptyStage.stderr.includes("nothing to walk"), `the message says why: ${emptyStage.stderr.trim()}`);
}

function verifyFailedWalk({ failing }) {
  assert.ok(!failing.problem, failing.problem);
  assert.strictEqual(failing.code, 2, "a failed walk makes the run exit 2");
  assert.ok(failing.ledger, "ledger.json is written");
  const entries = entriesOf(failing);
  assert.deepStrictEqual(entries.map((e) => e.name), ["empty-weight", "missing-element", "own-weight"], "all three experiences have an entry");
  assert.deepStrictEqual(entries.map((e) => Boolean(e.error)), [false, true, false], "only the middle walk failed");
  const { error } = entries[1];
  assert.strictEqual(error.step, "s1");
  assert.ok(error.message.includes("no visible element"), `literal message: ${error.message}`);
  assert.ok(fs.existsSync(path.join(failing.line.run_dir, error.screenshot)), "screenshot at the failure");
  assert.strictEqual(entries[2].totals.clicks, 5, "the next walk includes consent and four task clicks");
  assert.deepStrictEqual(entries[2].expectations.map((x) => x.state), ["pass", "pass"]);
  assert.strictEqual(failing.ledger.result.errors, 1);
  assert.ok(failing.stderr.includes("failed at step s1"), "the failure is also printed");
}

function verifyTwice({ shared, stage, proposedFunnel }) {
  const folders = fs.readdirSync(shared);
  assert.strictEqual(folders.length, 2, `two runs into one --out leave two run folders, found ${folders.length}`);
  assert.notStrictEqual(stage.line.run_dir, proposedFunnel.line.run_dir);
  assert.ok(folders.every((f) => /^\d{8}-\d{6}-[0-9a-f]{4}$/.test(f)), `run id shape: ${folders}`);
}

function driverOf(run, expected) {
  assert.ok(!run.problem, run.problem);
  assert.strictEqual(run.code, 0, `exit code, stderr: ${run.stderr.trim().slice(0, 300)}`);
  assert.deepStrictEqual({ tool: run.ledger.driver.tool, from: run.ledger.driver.from }, expected);
  return run.ledger.driver;
}

function verifyFallback({ missing }) {
  const driver = driverOf(missing, { tool: "playwright", from: "plugin" });
  assert.ok(driver.fallback_reason && driver.fallback_reason.includes("puppeteer-core"), `fallback_reason: ${driver.fallback_reason}`);
}

function verifyBrokenLauncher({ broken }) {
  const driver = driverOf(broken, { tool: "playwright", from: "plugin" });
  assert.strictEqual(driver.fallback_reason, "stub launch failed", `fallback_reason: ${driver.fallback_reason}`);
}

function verifyShot({ shotPass, shotPng, shotFail }) {
  assert.strictEqual(shotPass.code, 0, `exit code, stderr: ${shotPass.stderr.trim()}`);
  assert.strictEqual(JSON.parse(shotPass.stdout.trim()).ok, true);
  assert.ok(fs.statSync(shotPng).size > 0, "screenshot written");
  assert.strictEqual(shotFail.code, 1, "wrong regex exits 1");
  assert.strictEqual(JSON.parse(shotFail.stdout.trim()).ok, false);
}

// A page that answers an HTTP error is no evidence, however well its body paints. The site map records such pages on purpose.
function verifyErrorPage({ gone }) {
  assert.ok(!gone.problem, gone.problem);
  assert.notStrictEqual(gone.code, 0, "a start page that answers 404 does not exit 0");
  assert.ok(gone.ledger, "ledger.json is written");
  const [entry] = entriesOf(gone);
  assert.ok(entry && entry.error, "the walk entry records that the page did not load");
  assert.ok(entry.error.message.includes("404"), `the entry holds the status: ${entry.error.message}`);
}

function verifyShotErrorPage({ shotGone }) {
  assert.notStrictEqual(shotGone.code, 0, `shot.js exits non-zero on a page that answers 404, stdout: ${shotGone.stdout.trim()}`);
}

// One site captured with words, one with pictures only. A missing selector is a finding, not a failure.
function verifyTeardown({ outline, teardown, teardownDir }) {
  assert.strictEqual(outline.code, 0, `outline exit code, stderr: ${outline.stderr.trim()}`);
  assert.ok(outline.stdout.split("\n").some((l) => l.includes("Weight check")), "outline lists the block with the h1");
  assert.strictEqual(teardown.code, 0, `capture exit code, stderr: ${teardown.stderr.trim()}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(teardownDir, "manifest.json"), "utf8"));
  assert.deepStrictEqual(manifest.map((r) => [r.group, r.n]), [["hero", 1], ["hero", 2]]);
  manifest.forEach((r) => assert.ok(fs.statSync(path.join(teardownDir, r.file)).size > 0, `${r.file} written`));
  const [full, visual] = JSON.parse(fs.readFileSync(path.join(teardownDir, "copy.json"), "utf8"));
  assert.strictEqual(full.sections.find((s) => s.section === "hero").text, "Weight check");
  assert.strictEqual(full.sections.find((s) => s.section === "proof").note, "selector not found");
  assert.strictEqual(visual.sections.find((s) => s.section === "hero").text, undefined, "visual scope keeps no words");
}

// Each walk opens on window 1, the landing screen, and every window holds a screenshot and the text on top.
function verifyWindows(run) {
  for (const e of run.ledger.experiences.filter((x) => !x.error)) {
    assert.ok(e.windows.length >= 1, `${e.name} has no windows`);
    assert.deepStrictEqual([e.windows[0].n, e.windows[0].opened_by, e.windows[0].window], [1, "arrive", "landing"], `${e.name} window 1`);
    for (const w of e.windows) {
      assert.ok(w.shot && w.text.length > 0, `${e.name} window ${w.n} has a screenshot and text`);
      assert.ok(w.full_shot && fs.existsSync(path.join(run.line.run_dir, w.full_shot)), `${e.name} window ${w.n} has a shot of the whole content block`);
      assert.deepStrictEqual(Object.keys(w.cost), ["clicks", "keys", "scroll_px"], `${e.name} window ${w.n} cost`);
    }
    const spent = e.windows.reduce((sum, w) => sum + w.cost.clicks, 0);
    assert.ok(spent <= e.totals.clicks, `${e.name} windows count ${spent} clicks, more than the walk's ${e.totals.clicks}`);
  }
}

// The same run against itself: every window keeps its cost, and the whole walk comes first.
function verifyWindowDiff(run) {
  const { execFileSync } = require("child_process");
  const out = execFileSync(process.execPath, [path.join(__dirname, "..", "window-diff.js"), run.line.run_dir, run.line.run_dir, "--historical"], { encoding: "utf8" });
  const rows = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(rows.length > 1 && rows[0].window === "whole walk", "the first row is the whole walk");
  assert.ok(rows.every((r) => r.changed === "same cost"), `a run against itself changes nothing: ${rows.filter((r) => r.changed !== "same cost").map((r) => r.window)}`);
}

function buildChecks(runs, extras, tmpRoot) {
  const checks = [];
  for (const driver of DRIVERS) {
    FILES.forEach((name) => checks.push([`${name} [${driver}]`, () => verifyFile(runs, driver, name)]));
    checks.push([`green group exits 0 and red group exits 1 [${driver}]`, () => verifyGroups(runs, driver)]);
    checks.push([`--sweep names each dead control and counts it in the ledger [${driver}]`, () => verifySweep(runs[driver].sweep)]);
    checks.push([`--sweep records three taps, and a control that leaves the page gets one [${driver}]`, () => verifySweepTaps(runs[driver].sweep)]);
    checks.push([`--sweep skips submit controls and links that leave the browser [${driver}]`, () => verifySweepSkips(runs[driver].sweep)]);
    checks.push([`a run without --sweep writes no sweep.json and no count [${driver}]`, () => verifyNoSweep(runs[driver].green)]);
    checks.push([`every walk records its windows, landing first [${driver}]`, () => verifyWindows(runs[driver].green)]);
  }
  checks.push(["own-weight totals match across drivers", () => verifyTotalsMatch(runs)]);
  checks.push(["page passes: a driver that refuses forced colors is recorded as unsupported, and a page that will not open fails each pass in its own field", () => verifyRefusals(extras.refusals)]);
  checks.push(["window-diff of a run against itself reports the same cost everywhere", () => verifyWindowDiff(runs.playwright.green)]);
  checks.push(["window-diff counts the taps and keys after the last window in the whole-walk row", () => verifyLastScreenTaps()]);
  checks.push(["window-diff reports a swap and a tapped control that moved, and a move alone exits 0", () => verifyMoveRows()]);
  checks.push(["one browser launch per run, whatever the number of experiences", () => verifyLaunches(runs, extras)]);
  checks.push(["analytics policy: auto skips localhost, blocks other hosts", verifyPolicy]);
  checks.push(["funnel runs every experience its stages name", () => verifyFunnel(extras)]);
  checks.push(["--stage runs only that stage and an unknown stage lists the valid ids", () => verifyStage(extras)]);
  checks.push(["funnel status accepts proposed and rejects an unknown value", () => verifyFunnelStatus(extras)]);
  checks.push(["a stage lists exact pages: no partial pattern, no missing paths, no old path", verifyStagePaths]);
  checks.push(["journey page shows labels, visits, should sentences, problems, the approval, and the headline", () => M.verifyJourney(extras.map)]);
  checks.push(["journey page keeps ids, patterns, and event names inside the technical record", () => M.verifyWords(extras.map)]);
  checks.push(["journey page falls back to names and ids when the files give no words", () => M.verifyFallbacks(extras.map)]);
  checks.push(["a step card holds the visitor count and the effort in one place", () => M.verifyStepCard(extras.map)]);
  checks.push(["funnel board shows the top problems, the customer, and every problem", () => M.verifyBoard(extras.map)]);
  checks.push(["a funnel with no entry in stage-data.json says no visitor data", () => M.verifyOneEntry(extras.map)]);
  checks.push(["journey page shows a proposed walk for approval", () => M.verifyProposed(extras.map)]);
  checks.push(["journey page says a step was not walked", () => M.verifyNotWalked(extras.map)]);
  checks.push(["journey page shows a failed walk where it stopped", () => M.verifyFailed(extras.map)]);
  checks.push(["map page exits 2 on a folder with no ledger", () => M.verifyErrors(extras.map)]);
  for (const [name, check] of M.extra || []) checks.push([name, () => check(extras.map)]);
  for (const [name, check] of Contracts.checks) checks.push([name, check]);
  checks.push(["--sweep over experiences that walk two pages exits 2 before any browser opens", () => verifySweepOnePage(extras)]);
  checks.push(["a stage with no experiences is skipped by the funnel and refused by --stage", () => verifyEmptyStage(extras)]);
  checks.push(["a failed walk ends only itself, the ledger is written, and the run exits 2", () => verifyFailedWalk(extras)]);
  checks.push(["two runs leave two run folders", () => verifyTwice(extras)]);
  checks.push(["uninstalled project puppeteer-core falls back to plugin playwright", () => verifyFallback(extras)]);
  checks.push(["project puppeteer-core that fails to launch falls back with its error text", () => verifyBrokenLauncher(extras)]);
  checks.push(["installed project puppeteer-core is used", () => driverOf(extras.projectPuppeteer, { tool: "puppeteer", from: "project" })]);
  checks.push(["installed project playwright-core is used", () => driverOf(extras.projectPlaywright, { tool: "playwright", from: "project" })]);
  checks.push(["shot.js passes on the fixture and exits 1 on a wrong regex", () => verifyShot(extras)]);
  for (const [name, check] of ST.checks(extras.siteTokens)) checks.push([name, check]);
  checks.push(["an experience whose start page answers 404 exits non-zero and its entry says the page did not load, with the status", () => verifyErrorPage(extras)]);
  checks.push(["shot.js exits non-zero on a page that answers 404", () => verifyShotErrorPage(extras)]);
  checks.push(["a page that answers 404 reports the status when its first-paint capture is refused every time", () => assert.match(extras.refusedPaint, /404/)]);
  checks.push(["teardown.js outlines the fixture and captures words and pictures per scope", () => verifyTeardown(extras)]);
  for (const [name, check] of SM.checks) checks.push([name, () => check(extras.siteMap)]);
  checks.push(["temp profile count is unchanged", () => assert.strictEqual(H.countProfiles(tmpRoot), 0, "front-end-* folders leaked into the run's own temp folder")]);
  return checks;
}

async function main() {
  const originalTmp = ["TMPDIR", "TMP", "TEMP"].map((k) => [k, process.env[k]]);
  const tmpRoot = H.makeTempRoot();
  const work = H.makeWorkDir();
  const { server, base } = await H.startServer();
  const env = { base, work };
  let failed = 0;
  try {
    const [pw, pp, extras, verified, interfaceContract] = await Promise.all([
      runDriver(env, "playwright"), runDriver(env, "puppeteer"), runExtras(env),
      H.runScript("tests/verified-browser.test.js", []),
      H.runScript("tests/interface-contract.test.js", []),
    ]);
    assert.strictEqual(verified.code, 0, verified.stdout || verified.stderr);
    assert.strictEqual(interfaceContract.code, 0, interfaceContract.stdout || interfaceContract.stderr);
    extras.refusals = await collectRefusals();
    extras.refusedPaint = await refusedPaintError();
    extras.map = await M.buildPages({ funnelRun: extras.funnel, stageRun: extras.stage, proposedRun: pw.green, failingRun: extras.failing, work });
    for (const [name, check] of buildChecks({ playwright: pw, puppeteer: pp }, extras, tmpRoot)) {
      try {
        check();
        console.log(`PASS ${name}`);
      } catch (e) {
        failed += 1;
        console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`);
      }
    }
  } finally {
    server.close();
    fs.rmSync(work, { recursive: true, force: true });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    for (const [k, v] of originalTmp) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.log(`FAIL test run: ${e.message}`);
  process.exitCode = 1;
});
