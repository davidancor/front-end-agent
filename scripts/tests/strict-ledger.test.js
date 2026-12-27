// Run with node --test scripts/tests/strict-ledger.test.js.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { parseArgs } = require("../lib/cli");
const { buildLedger, counted, summarize } = require("../lib/ledger");
const { runExperience, runScript } = require("./harness");

async function serve(t, handler) {
  const server = http.createServer(handler);
  t.after(() => server.close());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  return file;
}

const CLEAN_PENDING_HTML =
  '<!doctype html><html lang="en"><head><title>Clean</title></head><body><main><h1>Clean</h1><p id="status">Pending</p></main></body></html>';
const CLEAN_BUTTON_HTML =
  '<!doctype html><html lang="en"><head><title>Clean</title></head><body><main><h1>Clean</h1><p id="status">Ready</p><button type="button">Open</button></main></body></html>';
const AXE_UNLABELED_HTML =
  '<!doctype html><html lang="en"><head><title>Search</title></head><body><main><h1>Search</h1><input id="q" type="text"></main></body></html>';

test("cli parseArgs maps --app and --strict to strict with no escape flag", () => {
  const base = ["exp.json", "--base", "http://127.0.0.1:3000", "--out", "out"];
  const plain = parseArgs(base);
  assert.equal(plain.strict, false);
  assert.equal("app" in plain, false);

  const app = parseArgs([...base, "--app"]);
  assert.equal(app.strict, true);
  assert.equal("app" in app, false);

  const strict = parseArgs([...base, "--strict"]);
  assert.equal(strict.strict, true);
  assert.equal("app" in strict, false);

  assert.throws(() => parseArgs([...base, "--no-strict"]), /unknown flag --no-strict/);
  assert.throws(() => parseArgs([]), /\[--app\] \[--strict\]/);
});

test("ledger exports summarize and counted and enforces strict mode on proposed_issues and axe_violations", () => {
  assert.equal(typeof summarize, "function");
  assert.equal(typeof counted, "function");

  const entry = {
    name: "sample",
    status: "proposed",
    size: "desktop",
    theme: "light",
    page: { body_background: "#ffffff" },
    expectations: [{ state: "drifted" }],
    budget: { over: [] },
    axe: [{ id: "label" }],
  };
  const legacy = summarize([entry]);
  assert.equal(legacy.proposed_issues, 1);
  assert.equal(legacy.axe_violations, 1);
  assert.equal(legacy.ok, true);

  const strict = summarize([entry], null, { strict: true });
  assert.equal(strict.proposed_issues, 1);
  assert.equal(strict.axe_violations, 1);
  assert.equal(strict.ok, false);

  const ledger = buildLedger({
    runId: "r1",
    started: "2026-01-01T00:00:00.000Z",
    base: "http://127.0.0.1:3000",
    driver: { tool: "playwright", launches: 1 },
    entries: [entry],
    sweep: null,
    strict: true,
  });
  assert.equal(ledger.result.ok, false);
  assert.equal(ledger.result.axe_violations, 1);
});

test("PF-2A: proposed expectation drift fails in --app, --strict, and surface:app funnel but passes in legacy mode", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf2a-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const base = await serve(t, (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(CLEAN_PENDING_HTML);
  });

  const expData = {
    schema_version: 1,
    name: "proposed-drift",
    status: "proposed",
    goal: "Check clean status text",
    path: "/",
    read: { status: { css: "#status", prop: "text" } },
    steps: [{ id: "check", do: "expect", read: "status", matches: "^Ready$" }],
  };
  const expFile = writeJson(path.join(work, "experiences", "proposed-drift.json"), expData);
  const funnelFile = writeJson(path.join(work, "funnels", "app-flow.json"), {
    schema_version: 1,
    name: "app-flow",
    goal: "Check app surface strict gate",
    surface: "app",
    stages: [{ id: "status", paths: ["/"], experiences: ["proposed-drift"] }],
  });

  const common = ["--base", base, "--sizes", "desktop", "--themes", "light"];

  const appRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-app"), "--app"]);
  assert.equal(appRun.code, 1, appRun.stderr);
  assert.equal(appRun.ledger.result.axe_violations, 0);
  assert.equal(appRun.ledger.result.proposed_issues, 1);
  assert.equal(appRun.ledger.result.ok, false);

  const strictRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-strict"), "--strict"]);
  assert.equal(strictRun.code, 1, strictRun.stderr);
  assert.equal(strictRun.ledger.result.axe_violations, 0);
  assert.equal(strictRun.ledger.result.proposed_issues, 1);
  assert.equal(strictRun.ledger.result.ok, false);

  const funnelRun = await runExperience([funnelFile, ...common, "--out", path.join(work, "out-funnel")]);
  assert.equal(funnelRun.code, 1, funnelRun.stderr);
  assert.equal(funnelRun.ledger.result.axe_violations, 0);
  assert.equal(funnelRun.ledger.result.proposed_issues, 1);
  assert.equal(funnelRun.ledger.result.ok, false);

  const legacyRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-legacy")]);
  assert.equal(legacyRun.code, 0, legacyRun.stderr);
  assert.equal(legacyRun.ledger.result.axe_violations, 0);
  assert.equal(legacyRun.ledger.result.proposed_issues, 1);
  assert.equal(legacyRun.ledger.result.ok, true);
});

test("PF-2A2: proposed budget overrun fails in --app and passes in legacy mode", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf2a2-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const base = await serve(t, (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(CLEAN_BUTTON_HTML);
  });

  const expFile = writeJson(path.join(work, "proposed-budget.json"), {
    schema_version: 1,
    name: "proposed-budget",
    status: "proposed",
    goal: "Open action within click budget",
    path: "/",
    read: { status: { css: "#status", prop: "text" } },
    budget: { baseline: { clicks: 0 } },
    steps: [
      { id: "open", do: "click", on: { role: "button", name: "Open" } },
      { id: "check", do: "expect", read: "status", matches: "^Ready$" },
    ],
  });

  const common = ["--base", base, "--sizes", "desktop", "--themes", "light"];

  const appRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-app"), "--app"]);
  assert.equal(appRun.code, 1, appRun.stderr);
  assert.equal(appRun.ledger.result.axe_violations, 0);
  assert.equal(appRun.ledger.result.drifted, 0);
  assert.equal(appRun.ledger.result.proposed_issues, 1);
  assert.equal(appRun.ledger.result.ok, false);

  const legacyRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-legacy")]);
  assert.equal(legacyRun.code, 0, legacyRun.stderr);
  assert.equal(legacyRun.ledger.result.axe_violations, 0);
  assert.equal(legacyRun.ledger.result.drifted, 0);
  assert.equal(legacyRun.ledger.result.proposed_issues, 1);
  assert.equal(legacyRun.ledger.result.ok, true);
});

test("PF-2B: axe violations fail in --app and --strict even on passing approved walks, while legacy stays ok", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf2b-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const base = await serve(t, (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(AXE_UNLABELED_HTML);
  });

  const expFile = writeJson(path.join(work, "approved-axe.json"), {
    schema_version: 1,
    name: "approved-axe",
    status: "approved",
    goal: "Verify search heading",
    path: "/",
    read: { heading: { css: "h1", prop: "text" } },
    steps: [{ id: "check", do: "expect", read: "heading", matches: "^Search$" }],
  });

  const common = ["--base", base, "--sizes", "desktop", "--themes", "light"];

  const appRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-app"), "--app"]);
  assert.equal(appRun.code, 1, appRun.stderr);
  assert.ok(appRun.ledger.result.axe_violations >= 1, "expected at least one axe violation");
  assert.equal(appRun.ledger.result.proposed_issues, 0);
  assert.equal(appRun.ledger.result.drifted, 0);
  assert.equal(appRun.ledger.result.over_baseline, 0);
  assert.equal(appRun.ledger.result.ok, false);

  const strictRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-strict"), "--strict"]);
  assert.equal(strictRun.code, 1, strictRun.stderr);
  assert.ok(strictRun.ledger.result.axe_violations >= 1, "expected at least one axe violation");
  assert.equal(strictRun.ledger.result.proposed_issues, 0);
  assert.equal(strictRun.ledger.result.ok, false);

  const legacyRun = await runExperience([expFile, ...common, "--out", path.join(work, "out-legacy")]);
  assert.equal(legacyRun.code, 0, legacyRun.stderr);
  assert.ok(legacyRun.ledger.result.axe_violations >= 1, "legacy still records axe_violations");
  assert.equal(legacyRun.ledger.result.proposed_issues, 0);
  assert.equal(legacyRun.ledger.result.ok, true);
});

test("PF-2C: runtime walk error exits 2 over strict axe quality failure", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf2c-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const base = await serve(t, (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(AXE_UNLABELED_HTML);
  });

  const dir = path.join(work, "walks");
  writeJson(path.join(dir, "01-missing-selector.json"), {
    schema_version: 1,
    name: "missing-selector",
    status: "approved",
    goal: "Trigger runtime selector failure",
    path: "/",
    steps: [{ id: "s1", do: "click", on: { css: "#does-not-exist" } }],
  });
  writeJson(path.join(dir, "02-approved-axe.json"), {
    schema_version: 1,
    name: "approved-axe",
    status: "approved",
    goal: "Verify search heading",
    path: "/",
    read: { heading: { css: "h1", prop: "text" } },
    steps: [{ id: "check", do: "expect", read: "heading", matches: "^Search$" }],
  });

  const run = await runExperience([
    dir,
    "--base",
    base,
    "--sizes",
    "desktop",
    "--themes",
    "light",
    "--out",
    path.join(work, "out-app"),
    "--app",
  ]);
  assert.equal(run.code, 2, run.stderr);
  assert.equal(run.ledger.result.errors, 1);
  assert.ok(run.ledger.result.axe_violations >= 1);
  assert.equal(run.ledger.result.ok, false);
  const failedWalk = run.ledger.experiences.find((e) => e.name === "missing-selector");
  assert.equal(failedWalk.error.step, "s1");
});

test("Phase 4 CLI fitness matrix: all four anti-greenwashing bypass payloads fail across route-map, experience, and check-handoff", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-fitness-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const base = await serve(t, (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(CLEAN_PENDING_HTML);
  });

  // 1. route-map.js fixture with missing experience file under experiences/
  const appRepo = path.join(work, "app-repo");
  fs.mkdirSync(path.join(appRepo, "app", "orders"), { recursive: true });
  fs.writeFileSync(path.join(appRepo, "app", "orders", "page.tsx"), "export default function Orders() { return <main>Orders</main>; }\n");
  const funnelsDir = path.join(work, "brand", "funnels");
  writeJson(path.join(funnelsDir, "orders.json"), {
    schema_version: 1,
    name: "orders",
    goal: "Review orders",
    surface: "app",
    stages: [{ id: "list", paths: ["/orders"], experiences: ["orders-populated"] }],
  });
  const routeOut = path.join(work, "route-out");

  // 2. experience.js --app fixture with proposed drift
  const expFile = writeJson(path.join(work, "strict-exp.json"), {
    schema_version: 1,
    name: "strict-drift",
    status: "proposed",
    goal: "Check clean status text",
    path: "/",
    read: { status: { css: "#status", prop: "text" } },
    steps: [{ id: "check", do: "expect", read: "status", matches: "^Ready$" }],
  });

  // 3 & 4. check-handoff.js --app fixtures for passive -populated walk and unexercised trace op
  const buildHandoffCase = (sub, experiences) => {
    const dir = path.join(work, sub);
    const runDir = path.join(dir, "run");
    const contractFile = writeJson(path.join(dir, "interface-contract.json"), {
      contract_version: "1",
      story_ids: ["S1.1"],
      routes: [{ operation_id: "ORD.001", method: "POST", path: "/v1/orders/submit" }],
      ui_hooks: { page: "/orders", test_ids: { submit: "submit-order-btn" }, required_labels: { submit: "Submit order" } },
    });
    const brandFile = writeJson(path.join(dir, "brand.json"), { name: "synthetic" });
    const funnelFile = writeJson(path.join(dir, "funnel.json"), {
      schema_version: 1,
      name: "orders",
      goal: "Submit an order",
      surface: "app",
      stages: [{ id: "submit", paths: ["/orders"], experiences: ["orders-populated"] }],
    });
    writeJson(path.join(runDir, "stage-data.json"), { funnels: {} });
    writeJson(path.join(runDir, "windows.json"), []);
    writeJson(path.join(runDir, "findings.json"), []);
    writeJson(path.join(runDir, "ledger.json"), { run_id: "r1", experiences });
    return writeJson(path.join(runDir, "handoff.json"), {
      schema_version: 1,
      brand: "synthetic",
      brand_pack: brandFile,
      funnel: "orders",
      funnel_file: funnelFile,
      stage: "submit",
      run_dir: runDir,
      stage_data: "stage-data.json",
      ledgers: ["ledger.json"],
      windows: "windows.json",
      findings: "findings.json",
      picked: [],
      interface_contracts: [contractFile],
    });
  };

  const passiveHandoff = buildHandoffCase("handoff-passive", [{
    name: "orders-populated",
    status: "approved",
    size: "desktop",
    theme: "dark",
    coverage_type: "task_complete",
    trace: { operation_ids: ["ORD.001"], state: "populated" },
    steps: [{ id: "s1", do: "shot" }],
    expectations: [],
    budget: { baseline: {}, over: [] },
    axe: [],
  }]);

  const unexercisedHandoff = buildHandoffCase("handoff-unexercised", [{
    name: "orders-populated",
    status: "approved",
    size: "desktop",
    theme: "dark",
    coverage_type: "task_complete",
    trace: { operation_ids: ["ORD.001"], state: "populated" },
    read: { status: { css: "#status", prop: "text" } },
    steps: [
      { id: "s1", do: "click", on: { css: "#unrelated-btn" } },
      { id: "s2", do: "reload" },
      { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
    ],
    expectations: [{ step: "s3", read: "status", state: "pass" }],
    budget: { baseline: {}, over: [] },
    axe: [],
  }]);

  const cases = [
    {
      name: "route-map missing walk file",
      script: "route-map.js",
      args: [appRepo, "--funnels", funnelsDir, "--out", routeOut],
      verify(out, json) {
        assert.equal(out.code, 0, out.stderr);
        assert.ok(json.checks.stage_without_walk > 0, `expected stage_without_walk > 0, got: ${JSON.stringify(json)}`);
      },
    },
    {
      name: "experience --app strict failure",
      script: "experience.js",
      args: [expFile, "--base", base, "--sizes", "desktop", "--themes", "light", "--out", path.join(work, "exp-out"), "--app"],
      verify(out, json) {
        assert.equal(out.code, 1, out.stderr);
        assert.equal(json.result.ok, false);
        assert.equal(json.result.proposed_issues, 1);
      },
    },
    {
      name: "check-handoff --app passive -populated walk",
      script: "check-handoff.js",
      args: [passiveHandoff, "--app"],
      verify(out, json) {
        assert.equal(out.code, 2, out.stderr);
        assert.equal(json.ok, false);
        assert.ok(json.problems.some((p) => p.includes("executed zero click, type, or select actions")), json.problems.join("; "));
      },
    },
    {
      name: "check-handoff --app unexercised trace operation_id",
      script: "check-handoff.js",
      args: [unexercisedHandoff, "--app"],
      verify(out, json) {
        assert.equal(out.code, 2, out.stderr);
        assert.equal(json.ok, false);
        assert.ok(json.problems.some((p) => p.includes('operation_id "ORD.001"') && p.includes("was not exercised")), json.problems.join("; "));
      },
    },
  ];

  for (const c of cases) {
    await t.test(c.name, async () => {
      const out = await runScript(c.script, c.args);
      const line = out.stdout.trim().split("\n").filter(Boolean).at(-1);
      assert.ok(line, `${c.script} produced no stdout JSON; stderr: ${out.stderr}`);
      c.verify(out, JSON.parse(line));
    });
  }
});
