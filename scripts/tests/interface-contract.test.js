// Synthetic ticketing tests for interface-contract, verification-pack, task-complete walks, live findings, blocked walks, and signed-in TTI.
const assert = require("assert");
const { spawnSync } = require("child_process");
const { EventEmitter } = require("events");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { test } = require("node:test");
const { loadExperience, schemaProblems } = require("../lib/load");
const { readInterfaceContract, loadContractIndex, traceProblems } = require("../lib/interface-contract");
const { walkExerciseProblems } = require("../lib/ledger");
const { checkFindings, checkHandoff, decisionReview } = require("../lib/contracts");
const { loadAuth } = require("../lib/driver/auth");
const { wrapPage } = require("../lib/driver/page");
const { createEvents } = require("../lib/driver/events");
const { entryOf } = require("../lib/walk");
const { buildModel } = require("../lib/map-model");
const { renderPage } = require("../lib/map-render");
const { runExperience } = require("./harness");

const SCRIPTS = path.resolve(__dirname, "..");

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}

function runCli(script, ...args) {
  const out = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { encoding: "utf8" });
  assert.ifError(out.error);
  const line = out.stdout.trim().split("\n").filter(Boolean).at(-1);
  return { code: out.status, stdout: out.stdout, stderr: out.stderr, json: line ? JSON.parse(line) : null };
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
}

function sampleContractV1() {
  return {
    contract_version: "1",
    story_ids: ["T1.1"],
    routes: [
      { operation_id: "TKT.001", method: "POST", path: "/v1/tickets/escalate", query_params: [], success_status: 200, error_statuses: [400, 409, 503] },
      { operation_id: "TKT.002", method: "GET", path: "/v1/tickets", query_params: [], success_status: 200, error_statuses: [500] },
    ],
    schemas: {},
    grants_and_standins: { principals: [], consumed_operations: ["TKT.009"], standin_endpoints: [], event_types: ["ticket_escalated"] },
    ui_hooks: {
      page: "/tickets",
      test_ids: { escalate_button: "escalate-ticket-btn", status_badge: "ticket-status-badge" },
      required_labels: { escalate_button: "Escalate ticket", escalated_status: "Escalated" },
    },
  };
}

function sampleContractPrdV2() {
  return {
    _schema: "module-7c.interface-contract.v1",
    contract_version: "1",
    story_ids: ["T2.1"],
    routes: [
      { contract_id: "OP.CREATE", method: "post", path: "/v2/tickets" },
      { contract_id: "OP.UPDATE", method: "PATCH", path: "/v2/tickets/:id" },
      { contract_id: "OP.DELETE", method: "DELETE", path: "/v2/tickets/:id" },
      { contract_id: "OP.LIST", method: "GET", path: "/v2/tickets" },
      { contract_id: "OP.CLI", kind: "script", path_or_entrypoint: "bin/tickets-sync" },
    ],
    grants_and_standins: {
      consumed_operations: [{ contract_id: "OP.EXTERNAL" }, "OP.LEGACY"],
    },
    ui_hooks: [
      { route_path: "/tickets", test_id: "create-ticket-btn", label: "Create ticket" },
      { route_path: "/tickets", test_id: "ticket-row-status" },
    ],
  };
}

function samplePack() {
  return {
    _schema: "prd.verification-pack.v1",
    status: "design-seed",
    test_bindings: [
      { test_row_id: "TR-1", surface: "ui", operation_id: "TKT.001", ui_page: "/tickets", ui_test_id: "escalate-ticket-btn" },
      { test_row_id: "TR-2", surface: "ui", operation_id: "TKT.002", ui_page: "/tickets", ui_test_id: "ticket-status-badge" },
    ],
    features: [
      {
        id: "VP.FT.ticket-escalation",
        slug: "ticket-escalation",
        use_case_ids: ["UC01", "UC02"],
        sub_features: [
          { id: "escalate-action", description: "Escalate ticket", use_case_ids: ["UC01"], test_row_ids: ["TR-1"], verdict: "NOT_YET_VERIFIED" },
          { id: "list-tickets", description: "List tickets", use_case_ids: ["UC02"], test_row_ids: ["TR-2"], verdict: "NOT_YET_VERIFIED" },
        ],
      },
    ],
  };
}

function validEscalationWalk(more = {}) {
  return {
    name: "ticket-escalation-populated",
    status: "approved",
    size: "desktop",
    theme: "dark",
    coverage_type: "task_complete",
    trace: { operation_ids: ["TKT.001", "TKT.002"], use_case_ids: ["UC01", "UC02"], tr_ids: ["TR-1", "TR-2"], state: "populated" },
    read: { status: { css: '[data-testid="ticket-status-badge"]', prop: "text" } },
    steps: [
      { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]', label: "Escalate ticket" } },
      { id: "s2", do: "reload" },
      { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
    ],
    expectations: [{ step: "s3", read: "status", state: "pass" }],
    budget: { baseline: {}, over: [] },
    axe: [],
    ...more,
  };
}

function baseFinding(more = {}) {
  return {
    code: "F1",
    funnel: "tickets-app",
    stage: "ticket-escalation",
    body: "hands",
    method: "heuristic-evaluation: 7 flexibility and efficiency",
    bucket: "ux problem",
    severity: 3,
    problem: "Action requires scroll.",
    fix: "Keep action visible on first screen.",
    evidence: [{ kind: "measured", what: "ledger: scroll_px 920" }],
    story_ids: ["T1.1"],
    use_case_ids: ["UC01"],
    tr_ids: ["TR-1"],
    operation_id: "TKT.001",
    ui_hook: "escalate-ticket-btn",
    ...more,
  };
}

function makeHandoffFixture(dir, {
  contract = sampleContractV1(),
  pack = samplePack(),
  experiences = [validEscalationWalk()],
  stageExperiences = ["ticket-escalation-populated"],
  findings = [baseFinding()],
  reviewId = null,
  decisions = null,
  picked = [],
  includeContractInHandoff = true,
  includePackInHandoff = true,
  ledgers = ["ledger.json"],
  extraLedgers = {},
  diskExperiences = null,
  funnelSurface = "app",
} = {}) {
  const contractFile = path.join(dir, "interface-contract.json");
  const packFile = path.join(dir, "verification-pack.json");
  const brandFile = path.join(dir, "brand.json");
  const funnelFile = diskExperiences ? path.join(dir, "funnels", "funnel.json") : path.join(dir, "funnel.json");
  const runDir = path.join(dir, "run");
  if (contract) writeJson(contractFile, contract);
  if (pack) writeJson(packFile, pack);
  if (diskExperiences) {
    for (const [stem, exp] of Object.entries(diskExperiences)) {
      writeJson(path.join(dir, "experiences", `${stem}.json`), exp);
    }
  }
  writeJson(brandFile, { name: "synthetic" });
  writeJson(funnelFile, {
    schema_version: 1,
    name: "tickets-app",
    goal: "Escalate a ticket.",
    surface: funnelSurface,
    stages: [{ id: "ticket-escalation", paths: ["/tickets"], experiences: stageExperiences }],
  });
  writeJson(path.join(runDir, "stage-data.json"), { funnels: {} });
  writeJson(path.join(runDir, "windows.json"), []);
  const ledger = {
    schema_version: 1,
    ...(reviewId && { review_id: reviewId }),
    run_id: "r1",
    started: "2026-01-01T00:00:00Z",
    base: "http://127.0.0.1:3000",
    driver: { tool: "playwright", version: "1.0", from: "project", launches: 1 },
    experiences,
  };
  writeJson(path.join(runDir, "ledger.json"), ledger);
  for (const [rel, data] of Object.entries(extraLedgers)) {
    writeJson(path.join(runDir, rel), data);
  }
  writeJson(path.join(runDir, "findings.json"), findings);
  if (decisions) writeJson(path.join(runDir, "decisions.json"), decisions);
  const handoffFile = path.join(runDir, "handoff.json");
  writeJson(handoffFile, {
    schema_version: 1,
    brand: "synthetic",
    brand_pack: brandFile,
    funnel: "tickets-app",
    funnel_file: funnelFile,
    stage: "ticket-escalation",
    run_dir: runDir,
    stage_data: "stage-data.json",
    ledgers,
    windows: "windows.json",
    findings: "findings.json",
    picked,
    ...(contract && includeContractInHandoff && { interface_contracts: [contractFile] }),
    ...(pack && includePackInHandoff && { verification_pack: packFile }),
  });
  return { runDir, contractFile, packFile, funnelFile, handoffFile, ledger };
}

test("readInterfaceContract parses v1 and real prd v2 contracts, write_operation_ids, and rejects malformed test_ids", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-ic-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const v1File = path.join(dir, "contract-v1.json");
  const v2File = path.join(dir, "contract-v2.json");
  const prdV2File = path.join(dir, "contract-prd-v2.json");
  const badFile = path.join(dir, "contract-bad.json");
  const badV2HookFile = path.join(dir, "contract-bad-v2.json");

  writeJson(v1File, sampleContractV1());
  writeJson(v2File, {
    _schema: "module-7c.interface-contract.v1",
    contract_version: "2",
    routes: [{ operation_id: "TKT.002", method: "GET", path: "/v1/tickets" }],
    ui_hooks: [{ page: "/tickets", test_ids: { list: "ticket-list" }, required_labels: { heading: "Tickets" } }],
  });
  writeJson(prdV2File, sampleContractPrdV2());
  const bad = sampleContractV1();
  bad.ui_hooks.test_ids.escalate_button = ".bad-selector";
  writeJson(badFile, bad);
  const badV2 = sampleContractPrdV2();
  badV2.ui_hooks[0].test_id = "Bad_ID";
  writeJson(badV2HookFile, badV2);

  const r1 = readInterfaceContract(v1File);
  assert.deepStrictEqual(r1.problems, []);
  assert.ok(r1.contract.story_ids.has("T1.1"));
  assert.ok(r1.contract.operation_ids.has("TKT.001"));
  assert.ok(r1.contract.operation_ids.has("TKT.002"));
  assert.ok(r1.contract.operation_ids.has("TKT.009"));
  assert.ok(r1.contract.write_operation_ids.has("TKT.001"));
  assert.ok(!r1.contract.write_operation_ids.has("TKT.002"));
  assert.ok(r1.contract.ui_test_ids.has("escalate-ticket-btn"));

  const r2 = readInterfaceContract(v2File);
  assert.deepStrictEqual(r2.problems, []);
  assert.strictEqual(r2.contract.version, "2");
  assert.ok(r2.contract.ui_test_ids.has("ticket-list"));
  assert.strictEqual(r2.contract.write_operation_ids.size, 0);

  const rPrdV2 = readInterfaceContract(prdV2File);
  assert.deepStrictEqual(rPrdV2.problems, []);
  assert.strictEqual(rPrdV2.contract.version, "2");
  assert.ok(rPrdV2.contract.operation_ids.has("OP.CREATE"));
  assert.ok(rPrdV2.contract.operation_ids.has("OP.UPDATE"));
  assert.ok(rPrdV2.contract.operation_ids.has("OP.DELETE"));
  assert.ok(rPrdV2.contract.operation_ids.has("OP.LIST"));
  assert.ok(rPrdV2.contract.operation_ids.has("OP.EXTERNAL"));
  assert.ok(rPrdV2.contract.operation_ids.has("OP.LEGACY"));
  assert.deepStrictEqual([...rPrdV2.contract.write_operation_ids].sort(), ["OP.CREATE", "OP.DELETE", "OP.UPDATE"]);
  assert.ok(rPrdV2.contract.ui_test_ids.has("create-ticket-btn"));
  assert.ok(rPrdV2.contract.ui_test_ids.has("ticket-row-status"));
  assert.ok(rPrdV2.contract.pages.includes("/tickets"));

  const rBad = readInterfaceContract(badFile);
  assert.strictEqual(rBad.contract, null);
  assert.ok(rBad.problems.some((p) => p.includes(".bad-selector")));

  const rBadV2 = readInterfaceContract(badV2HookFile);
  assert.strictEqual(rBadV2.contract, null);
  assert.ok(rBadV2.problems.some((p) => p.includes("Bad_ID")));
});

test("schemas accept optional coverage_type, defect_tag, source, and trace metadata and reject invalid enums", () => {
  assert.deepStrictEqual(
    schemaProblems("funnel", {
      schema_version: 1,
      name: "tickets-app",
      goal: "Escalate a waiting ticket.",
      surface: "app",
      stages: [
        {
          id: "ticket-escalation",
          paths: ["/tickets"],
          experiences: ["ticket-escalation-populated"],
          story_ids: ["T1.1"],
          use_case_ids: ["UC01"],
          tr_ids: ["TR-1"],
          interface_contract: "contracts/interface-contract.json",
          verification_pack: "contracts/verification-pack.json",
        },
      ],
    }),
    []
  );

  for (const coverageType of ["task_complete", "render_only", "blocked_by_product_defect"]) {
    assert.deepStrictEqual(
      schemaProblems("experience", {
        schema_version: 1,
        name: "ticket-escalation-populated",
        status: "proposed",
        goal: "Escalate a seeded ticket and see the updated status after reload.",
        path: "/tickets",
        coverage_type: coverageType,
        trace: {
          contract_file: "contracts/interface-contract.json",
          verification_pack: "contracts/verification-pack.json",
          story_ids: ["T1.1"],
          use_case_ids: ["UC01"],
          tr_ids: ["TR-1"],
          operation_ids: ["TKT.001"],
          state: "populated",
        },
        steps: [{ id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]', label: "Escalate ticket" } }],
      }),
      []
    );
  }
  assert.ok(
    schemaProblems("experience", {
      schema_version: 1,
      name: "bad-cov",
      status: "proposed",
      goal: "Invalid coverage type.",
      path: "/tickets",
      coverage_type: "smoke_only",
      steps: [{ id: "s1", do: "shot" }],
    }).some((p) => p.includes("coverage_type"))
  );

  for (const tag of ["missing_ui_entry", "hidden_control", "misrouted_action", "unexplained_block", "cross_surface_mismatch", "slow_route_tti", "tenant_hygiene_leak"]) {
    assert.deepStrictEqual(schemaProblems("findings", [baseFinding({ defect_tag: tag, source: "live" })]), []);
  }
  assert.deepStrictEqual(schemaProblems("findings", [baseFinding({ source: "loopback" })]), []);
  assert.ok(schemaProblems("findings", [baseFinding({ defect_tag: "unknown_tag" })]).some((p) => p.includes("defect_tag")));
  assert.ok(schemaProblems("findings", [baseFinding({ source: "production" })]).some((p) => p.includes("source")));
});

test("walk.js entryOf persists trace, coverage_type, tti_ms, and slow_tti (with -loading exemption)", () => {
  const baseExp = {
    name: "ticket-escalation-populated",
    status: "proposed",
    goal: "Escalate a ticket",
    path: "/tickets",
    coverage_type: "task_complete",
    trace: { use_case_ids: ["UC01"], tr_ids: ["TR-1"], operation_ids: ["TKT.001"], state: "populated" },
  };
  const size = { name: "desktop", viewport: { width: 1280, height: 800 } };
  const mkState = (ttiMs) => ({ steps: [], windows: [], checkpoint: { clicks: 0, keys: 0, scroll_px: 0 }, ttiMs, facts: null, ctx: null, page: null, error: null });

  const slowEntry = entryOf({ exp: baseExp, size, theme: "dark" }, mkState(3450));
  assert.deepStrictEqual(slowEntry.trace, baseExp.trace);
  assert.strictEqual(slowEntry.coverage_type, "task_complete");
  assert.strictEqual(slowEntry.page.tti_ms, 3450);
  assert.strictEqual(slowEntry.page.slow_tti, true);

  const fastEntry = entryOf({ exp: baseExp, size, theme: "dark" }, mkState(1200));
  assert.strictEqual(fastEntry.page.tti_ms, 1200);
  assert.strictEqual(fastEntry.page.slow_tti, false);

  const loadingByState = entryOf({ exp: { ...baseExp, trace: { ...baseExp.trace, state: "loading" } }, size, theme: "dark" }, mkState(4500));
  assert.strictEqual(loadingByState.page.tti_ms, 4500);
  assert.strictEqual(loadingByState.page.slow_tti, false);

  const loadingByName = entryOf({ exp: { ...baseExp, name: "tickets-loading", trace: undefined }, size, theme: "dark" }, mkState(4500));
  assert.strictEqual(loadingByName.page.slow_tti, false);
  assert.strictEqual("trace" in loadingByName, false);
});

test("traceProblems and checkHandoff reject undeclared story, operation, ui_hook, and TR IDs", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-trace-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { handoffFile, contractFile, packFile } = makeHandoffFixture(dir);

  const ok = checkHandoff(handoffFile, { app: true });
  assert.strictEqual(ok.ok, true, `expected valid handoff, got: ${ok.problems.join("; ")}`);

  const badProblems = traceProblems({
    findings: [baseFinding({ story_ids: ["T9.9"], operation_id: "TKT.999", ui_hook: "ghost-btn", tr_ids: ["TR-99"], use_case_ids: ["UC99"] })],
    contractFiles: [contractFile],
    packFile,
  });
  assert.strictEqual(badProblems.length, 5, `expected 5 mismatch errors, got: ${badProblems.join("; ")}`);
});

test("walkExerciseProblems enforces mutating actions, reload+expect, proposed drift, and render_only rules", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-walk-trace-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const v1File = path.join(dir, "v1.json");
  const v2File = path.join(dir, "v2.json");
  writeJson(v1File, sampleContractV1());
  writeJson(v2File, sampleContractPrdV2());
  const v1Index = loadContractIndex([v1File]);
  const v2Index = loadContractIndex([v2File]);

  // 1. Passive write walk rejected
  const passiveProblems = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-escalation-populated",
        status: "approved",
        size: "desktop",
        theme: "dark",
        coverage_type: "task_complete",
        trace: { operation_ids: ["TKT.001"], state: "populated" },
        steps: [{ id: "s1", do: "shot" }, { id: "s2", do: "expect" }],
        expectations: [{ step: "s2", state: "pass" }],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.ok(passiveProblems.some((p) => p.includes("executed zero click, type, or select actions")), `expected passive rejection, got: ${passiveProblems}`);

  // 2. press Tab + reload + expect bypass rejected
  const pressBypass = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-escalation-populated",
        status: "approved",
        size: "desktop",
        theme: "dark",
        coverage_type: "task_complete",
        trace: { operation_ids: ["TKT.001"], state: "populated" },
        steps: [{ id: "s1", do: "press", key: "Tab" }, { id: "s2", do: "reload" }, { id: "s3", do: "expect" }],
        expectations: [{ step: "s3", state: "pass" }],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.ok(pressBypass.some((p) => p.includes("executed zero click, type, or select actions")), `expected press bypass rejection, got: ${pressBypass}`);

  // 3. status: "proposed" with drifted post-reload expect rejected
  const proposedDrift = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-escalation-populated",
        status: "proposed",
        size: "desktop",
        theme: "dark",
        coverage_type: "task_complete",
        trace: { operation_ids: ["TKT.001"], state: "populated" },
        steps: [
          { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
          { id: "s2", do: "reload" },
          { id: "s3", do: "expect" },
        ],
        expectations: [{ step: "s3", state: "drifted" }],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.ok(proposedDrift.some((p) => p.includes("drifted")), `expected proposed drift rejection, got: ${proposedDrift}`);

  // 4. click + expect without reload on write walk rejected
  const missingReload = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-escalation-populated",
        status: "approved",
        size: "desktop",
        theme: "dark",
        trace: { operation_ids: ["TKT.001"], state: "populated" },
        steps: [
          { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
          { id: "s2", do: "expect" },
        ],
        expectations: [{ step: "s2", state: "pass" }],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.ok(missingReload.some((p) => p.includes("reload")), `expected reload rejection, got: ${missingReload}`);

  // 5. render_only claiming write op or persisted outcomes rejected
  const renderOnlyWrite = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-escalation-empty",
        status: "approved",
        size: "desktop",
        theme: "dark",
        coverage_type: "render_only",
        trace: { operation_ids: ["TKT.001"], state: "empty" },
        outcomes: [{ step: "s2", kind: "persisted" }],
        steps: [{ id: "s1", do: "shot" }],
        expectations: [],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.ok(renderOnlyWrite.some((p) => p.includes("render_only") && p.includes("write operation")), `expected render_only write rejection, got: ${renderOnlyWrite}`);
  assert.ok(renderOnlyWrite.some((p) => p.includes("persisted outcomes")), `expected render_only persisted rejection, got: ${renderOnlyWrite}`);

  // 6. Read-only GET render_only accepted when passing expect reads the contract hook
  const readOnlyOk = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "tickets-list-populated",
        status: "approved",
        size: "desktop",
        theme: "dark",
        coverage_type: "render_only",
        trace: { operation_ids: ["TKT.002"], state: "populated" },
        read: { status: { css: '[data-testid="ticket-status-badge"]', prop: "text" } },
        steps: [{ id: "s1", do: "expect", read: "status" }, { id: "s2", do: "shot" }],
        expectations: [{ step: "s1", read: "status", state: "pass" }],
      }],
    }],
    contractIndex: v1Index,
  });
  assert.deepStrictEqual(readOnlyOk, []);

  // 7. Genuine click/type + reload + passing expect accepted (against prd v2 contract_id too)
  const genuineOk = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "ticket-create-populated",
        status: "proposed",
        size: "desktop",
        theme: "dark",
        coverage_type: "task_complete",
        trace: { operation_ids: ["OP.CREATE"], state: "populated" },
        steps: [
          { id: "s0", do: "setup", steps: [] },
          { id: "s1", do: "type", on: { css: "#title" } },
          { id: "s2", do: "click", on: { role: "button", name: "Create ticket" } },
          { id: "s3", do: "reload" },
          { id: "s4", do: "expect" },
        ],
        expectations: [{ step: "s4", state: "pass" }],
      }],
    }],
    contractIndex: v2Index,
  });
  assert.deepStrictEqual(genuineOk, []);

  // 8. task_complete without linked contracts still enforces mutating step + passing post-action expect
  const unlinkedPassive = walkExerciseProblems({
    ledgers: [{
      experiences: [{
        name: "local-save",
        status: "proposed",
        size: "desktop",
        theme: "dark",
        coverage_type: "task_complete",
        steps: [{ id: "s1", do: "press", key: "Tab" }, { id: "s2", do: "expect" }],
        expectations: [{ step: "s2", state: "pass" }],
      }],
    }],
  });
  assert.ok(unlinkedPassive.some((p) => p.includes("executed zero click, type, or select actions")));
});

test("blocked_by_product_defect with walk.error passes only with matching sev 3/4 defect_tag finding", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-blocked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reviewId = "9e83a7ee-5855-4470-8df2-449e7383b573";
  const goodWalk = {
    name: "ticket-list-populated",
    status: "approved",
    size: "desktop",
    theme: "dark",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], use_case_ids: ["UC02"], tr_ids: ["TR-2"], state: "populated" },
    read: { status: { css: '[data-testid="ticket-status-badge"]', prop: "text" } },
    steps: [
      { id: "s1", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
      { id: "s2", do: "shot" },
    ],
    expectations: [{ step: "s1", read: "status", state: "pass" }],
    budget: { baseline: {}, over: [] },
    axe: [],
    windows: [{
      visit_id: "@arrival",
      n: 1,
      text: "Tickets",
      shot: "w1.png",
      inventory: { items: [{ id: "1.1.h1", kind: "text", name: "", text: "Tickets" }], incomplete: [] },
      cost: { clicks: 0, keys: 0, scroll_px: 0 },
    }],
  };
  const blockedWalk = {
    name: "ticket-escalation-populated",
    status: "proposed",
    size: "desktop",
    theme: "dark",
    coverage_type: "blocked_by_product_defect",
    trace: { operation_ids: ["TKT.001"], use_case_ids: ["UC01"], tr_ids: ["TR-1"], state: "populated" },
    steps: [],
    expectations: [],
    budget: { baseline: {}, over: [] },
    axe: [],
    windows: [],
    error: { step: "s1", message: "step s1: no visible element for escalate-ticket-btn after 5000 ms", screenshot: null },
  };
  const defectFinding = baseFinding({
    code: "F1",
    severity: 4,
    defect_tag: "missing_ui_entry",
    fix: "none",
    use_case_ids: ["UC01"],
    tr_ids: ["TR-1"],
  });
  const decisions = {
    review_id: reviewId,
    decisions: [{
      action: "keep",
      state: { name: "ticket-list-populated", size: "desktop", theme: "dark", visit_id: "@arrival" },
      targets: [{ id: "1.1.h1" }],
      reason: "Primary page heading.",
    }],
  };

  // Accepted with matching sev 4 defect_tag finding
  const okFixture = makeHandoffFixture(path.join(dir, "ok"), {
    reviewId,
    experiences: [goodWalk, blockedWalk],
    stageExperiences: ["ticket-list-populated", "ticket-escalation-populated"],
    findings: [defectFinding],
    decisions,
  });
  const okCheck = checkHandoff(okFixture.handoffFile, { app: true });
  assert.strictEqual(okCheck.ok, true, `expected blocked walk with defect finding to pass, got: ${okCheck.problems.join("; ")}`);
  const okFindingsCli = checkFindings(path.join(okFixture.runDir, "findings.json"));
  assert.strictEqual(okFindingsCli.ok, true, `expected checkFindings to pass, got: ${okFindingsCli.problems.join("; ")}`);

  // Rejected without matching defect_tag finding
  const missingDefect = makeHandoffFixture(path.join(dir, "missing"), {
    reviewId,
    experiences: [goodWalk, blockedWalk],
    stageExperiences: ["ticket-list-populated", "ticket-escalation-populated"],
    findings: [baseFinding({ code: "F1", severity: 2, defect_tag: "missing_ui_entry", fix: "none", use_case_ids: ["UC01"], tr_ids: ["TR-1"] })],
    decisions,
  });
  const badCheck = checkHandoff(missingDefect.handoffFile, { app: true });
  assert.strictEqual(badCheck.ok, false);
  assert.ok(badCheck.problems.some((p) => p.includes("blocked_by_product_defect")));
  assert.ok(badCheck.problems.some((p) => p.includes("ended before it could verify coverage")));

  // Normal non-blocked walk with walk.error still rejected
  const normalBroken = makeHandoffFixture(path.join(dir, "normal-broken"), {
    reviewId,
    experiences: [goodWalk, { ...blockedWalk, coverage_type: "task_complete" }],
    stageExperiences: ["ticket-list-populated", "ticket-escalation-populated"],
    findings: [defectFinding],
    decisions,
  });
  const brokenReview = decisionReview(normalBroken.runDir, normalBroken.ledger, [defectFinding]);
  assert.ok(brokenReview.problems.some((p) => p.includes("ended before it could verify coverage")));
});

test("source: live findings pass check-findings and check-handoff --app only with local evidence in runDir, and auth.js stays loopback-only", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-live-finding-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const reviewId = "9e83a7ee-5855-4470-8df2-449e7383b573";
  const goodWalk = {
    name: "ticket-list-populated",
    status: "approved",
    size: "desktop",
    theme: "dark",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], use_case_ids: ["UC02"], tr_ids: ["TR-2"], state: "populated" },
    read: { status: { css: '[data-testid="ticket-status-badge"]', prop: "text" } },
    steps: [
      { id: "s1", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
      { id: "s2", do: "shot" },
    ],
    expectations: [{ step: "s1", read: "status", state: "pass" }],
    budget: { baseline: {}, over: [] },
    axe: [],
    windows: [{
      visit_id: "@arrival",
      n: 1,
      text: "Tickets",
      shot: "w1.png",
      inventory: { items: [{ id: "1.1.h1", kind: "text", name: "", text: "Tickets" }], incomplete: [] },
      cost: { clicks: 0, keys: 0, scroll_px: 0 },
    }],
  };
  const decisions = {
    review_id: reviewId,
    decisions: [{
      action: "keep",
      state: { name: "ticket-list-populated", size: "desktop", theme: "dark", visit_id: "@arrival" },
      targets: [{ id: "1.1.h1" }],
      reason: "Primary page heading.",
    }],
  };
  const liveFinding = baseFinding({
    code: "F1",
    source: "live",
    defect_tag: "cross_surface_mismatch",
    fix: "Sync badge count between /tickets and /overview.",
    evidence: [{ kind: "measured", what: "live-chrome: /tickets screenshot live/tickets-live.png" }],
  });

  const fx = makeHandoffFixture(path.join(dir, "valid"), {
    reviewId,
    experiences: [goodWalk],
    stageExperiences: ["ticket-list-populated"],
    findings: [liveFinding],
    decisions,
    picked: ["F1"],
  });
  fs.mkdirSync(path.join(fx.runDir, "live"), { recursive: true });
  fs.writeFileSync(path.join(fx.runDir, "live", "tickets-live.png"), Buffer.from("89504e470d0a1a0a0000000d", "hex"));

  const cfOk = runCli("check-findings.js", path.join(fx.runDir, "findings.json"));
  assert.strictEqual(cfOk.code, 0, cfOk.stdout + cfOk.stderr);
  assert.strictEqual(cfOk.json.ok, true);

  const chOk = runCli("check-handoff.js", fx.handoffFile, "--app");
  assert.strictEqual(chOk.code, 0, chOk.stdout + chOk.stderr);
  assert.strictEqual(chOk.json.ok, true);

  // Missing local evidence file fails both check-findings and check-handoff
  const badFx = makeHandoffFixture(path.join(dir, "missing-file"), {
    reviewId,
    experiences: [goodWalk],
    stageExperiences: ["ticket-list-populated"],
    findings: [baseFinding({
      code: "F1",
      source: "live",
      fix: "Sync badge count.",
      evidence: [{ kind: "measured", what: "live-chrome: /tickets screenshot live/missing.png" }],
    })],
    decisions,
  });
  const cfBad = runCli("check-findings.js", path.join(badFx.runDir, "findings.json"));
  assert.strictEqual(cfBad.code, 2);
  assert.ok(cfBad.json.problems.some((p) => p.includes("source: live")));

  const chBad = runCli("check-handoff.js", badFx.handoffFile, "--app");
  assert.strictEqual(chBad.code, 2);
  assert.ok(chBad.json.problems.some((p) => p.includes("source: live")));

  // Path traversal outside runDir is rejected
  fs.writeFileSync(path.join(dir, "outside.png"), "nonempty");
  const escapeFx = makeHandoffFixture(path.join(dir, "escape"), {
    reviewId,
    experiences: [goodWalk],
    stageExperiences: ["ticket-list-populated"],
    findings: [baseFinding({
      code: "F1",
      source: "live",
      fix: "Sync badge count.",
      evidence: [{ kind: "measured", what: "../../outside.png" }],
    })],
    decisions,
  });
  assert.strictEqual(checkFindings(path.join(escapeFx.runDir, "findings.json")).ok, false);

  // auth.js strictly rejects non-loopback origins
  const fakeState = path.join(dir, "state.json");
  writeJson(fakeState, { origin: "https://app.example.com", cookies: [], origins: [] });
  assert.throws(
    () => loadAuth({ "storage-state": fakeState, "expect-selector": "#member", "expect-path": "/tickets" }, "https://app.example.com"),
    /loopback/i
  );
});

test("driver/page.js excludes screenshot capture latency from authenticated tti_ms", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-tti-unit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const url = "http://127.0.0.1:4123/member";
  const frame = {};
  const raw = Object.assign(new EventEmitter(), {
    mainFrame: () => frame,
    url: () => url,
    goto: async () => ({ status: () => 200, url: () => url }),
    evaluate: async (fn, arg) => {
      if (arg && arg.selector === "#member") return true;
      return { url, fp_ms: 15, fcp_ms: 25 };
    },
  });
  const cdp = {
    send: async (method) => (method === "Page.addScriptToEvaluateOnNewDocument" ? { identifier: "1" } : {}),
  };
  let shotDelayRan = false;
  const page = wrapPage(raw, createEvents(), {
    auth: { origin: "http://127.0.0.1:4123", pathnames: ["/member"], selector: "#member", cookies: [], storage: [] },
    cdp,
    waitIdle: async () => new Promise((r) => setTimeout(r, 40)),
    screenshot: async () => {
      await new Promise((r) => setTimeout(r, 450));
      shotDelayRan = true;
      return Buffer.from("89504e470d0a1a0a", "hex");
    },
  });
  const shotFile = path.join(dir, "first-paint.png");
  const res = await page.goto(url, { idleMs: 1000, paintShot: shotFile, waitReady: true });
  assert.strictEqual(shotDelayRan, true);
  assert.ok(Number.isInteger(res.tti_ms), `expected integer tti_ms, got ${res.tti_ms}`);
  assert.ok(res.tti_ms >= 30 && res.tti_ms < 300, `screenshot latency leaked into tti_ms: ${res.tti_ms}`);
  assert.ok(res.paint.shot_ms >= 450, `expected paint.shot_ms to reflect total time including screenshot: ${res.paint.shot_ms}`);
});

test("signed-in experience.js persists trace/coverage_type and measures slow_tti > 3000ms without AUTH_FAILURE", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-tti-e2e-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (!(req.headers.cookie || "").includes("fixture_session=ok")) {
      res.writeHead(302, { Location: "/sign-in" });
      return res.end();
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    const delayMs = pathname === "/slow" ? 3200 : 0;
    res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">
      <title>Signed-in TTI</title><main><h1 id="title">Tickets</h1><div id="mount"></div></main>
      <script>
        setTimeout(() => {
          const el = document.createElement("p");
          el.id = "member";
          el.textContent = "Synthetic Member";
          document.querySelector("#mount").appendChild(el);
        }, ${delayMs});
      </script>`);
  });
  t.after(() => server.close());
  const base = await listen(server);
  const stateFile = path.join(dir, "state.json");
  writeJson(stateFile, {
    origin: base,
    cookies: [{ name: "fixture_session", value: "ok", domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }],
    origins: [],
  });

  const fastExp = path.join(dir, "fast.json");
  writeJson(fastExp, {
    schema_version: 1,
    name: "tickets-fast-populated",
    status: "proposed",
    goal: "Load fast signed-in route",
    path: "/fast",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], use_case_ids: ["UC02"], tr_ids: ["TR-2"], state: "populated" },
    steps: [{ id: "s1", do: "shot" }],
  });
  const slowExp = path.join(dir, "slow.json");
  writeJson(slowExp, {
    schema_version: 1,
    name: "tickets-slow-populated",
    status: "proposed",
    goal: "Load slow signed-in route (> 3s)",
    path: "/slow",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], use_case_ids: ["UC02"], tr_ids: ["TR-2"], state: "populated" },
    steps: [{ id: "s1", do: "shot" }],
  });
  const loadingExp = path.join(dir, "loading.json");
  writeJson(loadingExp, {
    schema_version: 1,
    name: "tickets-slow-loading",
    status: "proposed",
    goal: "Load explicit loading state",
    path: "/slow",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], state: "loading" },
    steps: [{ id: "s1", do: "shot" }],
  });

  const out = path.join(dir, "out");
  const authFlags = ["--storage-state", stateFile, "--expect-selector", "#member", "--expect-path", "/fast,/slow"];
  const commonFlags = ["--base", base, "--out", out, "--driver", "playwright", "--sizes", "desktop", "--themes", "dark", "--block-analytics", "on", ...authFlags];

  const fastRun = await runExperience([fastExp, ...commonFlags]);
  assert.strictEqual(fastRun.code, 0, fastRun.stderr);
  const fastEntry = fastRun.ledger.experiences[0];
  assert.strictEqual(fastEntry.coverage_type, "render_only");
  assert.deepStrictEqual(fastEntry.trace.operation_ids, ["TKT.002"]);
  assert.ok(Number.isInteger(fastEntry.page.tti_ms) && fastEntry.page.tti_ms <= 3000, `fast tti_ms: ${fastEntry.page.tti_ms}`);
  assert.strictEqual(fastEntry.page.slow_tti, false);

  const slowRun = await runExperience([slowExp, ...commonFlags]);
  assert.strictEqual(slowRun.code, 0, `slow route should not abort with AUTH_FAILURE: ${slowRun.stderr}`);
  const slowEntry = slowRun.ledger.experiences[0];
  assert.ok(Number.isInteger(slowEntry.page.tti_ms) && slowEntry.page.tti_ms > 3000, `slow tti_ms: ${slowEntry.page.tti_ms}`);
  assert.strictEqual(slowEntry.page.slow_tti, true);

  const loadingRun = await runExperience([loadingExp, ...commonFlags]);
  assert.strictEqual(loadingRun.code, 0, loadingRun.stderr);
  const loadingEntry = loadingRun.ledger.experiences[0];
  assert.ok(Number.isInteger(loadingEntry.page.tti_ms) && loadingEntry.page.tti_ms > 3000, `loading tti_ms: ${loadingEntry.page.tti_ms}`);
  assert.strictEqual(loadingEntry.page.slow_tti, false);
});

test("board renderer includes Story / Op column only when trace fields exist", () => {
  const ledger = {
    run_id: "r1",
    started: "2026-01-01T00:00:00Z",
    base: "http://127.0.0.1:3000",
    driver: { tool: "playwright", version: "1.0", from: "project", launches: 1 },
    experiences: [],
  };
  const funnels = [
    {
      schema_version: 1,
      name: "tickets-app",
      title: "Tickets",
      goal: "Escalate a ticket.",
      surface: "app",
      stages: [{ id: "ticket-escalation", label: "Escalate", paths: ["/tickets"], experiences: [], story_ids: ["T1.1"], tr_ids: ["TR-1"] }],
    },
  ];
  const finding = baseFinding();
  const modelWith = buildModel({ ledger, stageData: null, funnels, findings: [finding], app: true });
  const htmlWith = renderPage({ model: modelWith, windows: [], title: "Board", withFindings: true });
  assert.ok(htmlWith.includes("<th>Story / Op</th>"));
  assert.ok(htmlWith.includes("T1.1 · UC01 · TR-1 · TKT.001 · #escalate-ticket-btn"));
  assert.ok(htmlWith.includes("Trace: T1.1 · TR-1"));

  const plainFinding = { ...finding };
  delete plainFinding.story_ids;
  delete plainFinding.use_case_ids;
  delete plainFinding.tr_ids;
  delete plainFinding.operation_id;
  delete plainFinding.ui_hook;
  const plainFunnel = [{ ...funnels[0], stages: [{ id: "ticket-escalation", label: "Escalate", paths: ["/tickets"], experiences: [] }] }];
  const modelPlain = buildModel({ ledger, stageData: null, funnels: plainFunnel, findings: [plainFinding], app: true });
  const htmlPlain = renderPage({ model: modelPlain, windows: [], title: "Board", withFindings: true });
  assert.ok(!htmlPlain.includes("<th>Story / Op</th>"));
  assert.ok(!htmlPlain.includes("Trace:"));
});

test("PF-3A: passive -populated walks, consent-only clicks, and skipped-on-phone clicks exit 2", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3a-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 1. Passive wait/scroll/expect/reload/shot only
  const passiveFx = makeHandoffFixture(path.join(dir, "passive"), {
    experiences: [validEscalationWalk({
      steps: [
        { id: "s1", do: "wait", ms: 100 },
        { id: "s2", do: "scroll", px: 200 },
        { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
        { id: "s4", do: "reload" },
        { id: "s5", do: "shot" },
      ],
    })],
  });
  const passiveOut = runCli("check-handoff.js", passiveFx.handoffFile, "--app");
  assert.strictEqual(passiveOut.code, 2);
  assert.ok(
    passiveOut.json.problems.some((p) => p.includes("ticket-escalation-populated") && p.includes("executed zero click, type, or select actions")),
    `expected PF-3A passive error, got: ${passiveOut.json.problems.join("; ")}`
  );

  // 2. Clicks only first_visit.step consent button
  const consentFx = makeHandoffFixture(path.join(dir, "consent-only"), {
    experiences: [validEscalationWalk({
      first_visit: { mode: "choices", choice: "accept", step: "consent-accept" },
      steps: [
        { id: "consent-accept", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
        { id: "s2", do: "reload" },
        { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
      ],
    })],
  });
  const consentOut = runCli("check-handoff.js", consentFx.handoffFile, "--app");
  assert.strictEqual(consentOut.code, 2);
  assert.ok(
    consentOut.json.problems.some((p) => p.includes("ticket-escalation-populated") && p.includes("executed zero click, type, or select actions")),
    `expected PF-3A consent-only error, got: ${consentOut.json.problems.join("; ")}`
  );

  // 3. Click marked only: "desktop" so phone/dark is skipped
  const phoneSkippedFx = makeHandoffFixture(path.join(dir, "phone-skipped"), {
    experiences: [
      validEscalationWalk({ size: "desktop", theme: "dark" }),
      validEscalationWalk({
        size: "phone",
        theme: "dark",
        steps: [
          { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' }, skipped: "only desktop" },
          { id: "s2", do: "reload" },
          { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
        ],
      }),
    ],
  });
  const phoneOut = runCli("check-handoff.js", phoneSkippedFx.handoffFile, "--app");
  assert.strictEqual(phoneOut.code, 2);
  assert.ok(
    phoneOut.json.problems.some((p) => p.includes("ticket-escalation-populated (phone/dark)") && p.includes("executed zero click, type, or select actions")),
    `expected PF-3A phone-skipped error, got: ${phoneOut.json.problems.join("; ")}`
  );
});

test("PF-3B: schema rejects 2-item step IDs and checkHandoff blocks overriding contract-bound operation_id and use_case_id", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3b-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const twoOpsFile = path.join(dir, "two-ops.json");
  writeJson(twoOpsFile, {
    schema_version: 1,
    name: "two-ops",
    status: "proposed",
    goal: "Attempt two op IDs on one click",
    path: "/tickets",
    steps: [{ id: "s1", do: "click", on: { css: "#menu" }, operation_ids: ["TKT.001", "TKT.002"] }],
  });
  const loaded = loadExperience(twoOpsFile);
  assert.ok(loaded.problems && loaded.problems.some((p) => p.includes("operation_ids")), `expected schema rejection for 2-item operation_ids, got: ${loaded.problems}`);

  const overrideFx = makeHandoffFixture(path.join(dir, "override"), {
    experiences: [validEscalationWalk({
      steps: [
        { id: "s1", do: "click", on: { css: "#menu" }, operation_ids: ["TKT.001"], use_case_ids: ["UC01"] },
        { id: "s2", do: "reload" },
        { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "pass" } },
      ],
    })],
  });
  const out = runCli("check-handoff.js", overrideFx.handoffFile, "--app");
  assert.strictEqual(out.code, 2);
  assert.ok(out.json.problems.some((p) => p.includes('cannot override contract-bound operation_id "TKT.001"')), `got: ${out.json.problems.join("; ")}`);
  assert.ok(out.json.problems.some((p) => p.includes('cannot override contract-bound use_case_id "UC01"')), `got: ${out.json.problems.join("; ")}`);
});

test("PF-3C: schema rejects passive step attribution before launch and checkHandoff rejects drifted expect steps", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3c-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const passiveSteps = [
    { id: "p1", do: "shot", operation_ids: ["TKT.002"] },
    { id: "p2", do: "wait", ms: 50, use_case_ids: ["UC02"] },
    { id: "p3", do: "scroll", px: 100, operation_ids: ["TKT.002"] },
    { id: "p4", do: "reload", use_case_ids: ["UC02"] },
    { id: "p5", do: "setup", steps: [{ do: "wait", ms: 10 }], operation_ids: ["TKT.002"] },
  ];
  for (const step of passiveSteps) {
    const expFile = path.join(dir, `passive-${step.do}.json`);
    writeJson(expFile, {
      schema_version: 1,
      name: `passive-${step.do}`,
      status: "proposed",
      goal: "Passive attribution must fail schema",
      path: "/tickets",
      steps: [step],
    });
    const res = loadExperience(expFile);
    assert.ok(res.problems && res.problems.length > 0, `expected loadExperience to reject ${step.do} with attribution`);
  }

  // Drifted expect step does not exercise TKT.002 or UC02
  const driftedFx = makeHandoffFixture(path.join(dir, "drifted-expect"), {
    experiences: [validEscalationWalk({
      expectations: [{ step: "s3", read: "status", state: "drifted" }],
      steps: [
        { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
        { id: "s2", do: "reload" },
        { id: "s3", do: "expect", read: "status", expectation: { read: "status", state: "drifted" } },
      ],
    })],
  });
  const out = runCli("check-handoff.js", driftedFx.handoffFile, "--app");
  assert.strictEqual(out.code, 2);
  assert.ok(out.json.problems.some((p) => p.includes("TKT.002") && p.includes("was not exercised")), `got: ${out.json.problems.join("; ")}`);
  assert.ok(out.json.problems.some((p) => p.includes("UC02") && p.includes("was not exercised")), `got: ${out.json.problems.join("; ")}`);
});

test("PF-3D: disk catalog matches by experience.name and catches stripped trace and unexercised UC02", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3d-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const diskExp = {
    schema_version: 1,
    name: "ticket-escalation-populated",
    status: "approved",
    goal: "Escalate ticket",
    path: "/tickets",
    coverage_type: "task_complete",
    trace: { operation_ids: ["TKT.001"], use_case_ids: ["UC01", "UC02"], tr_ids: ["TR-1", "TR-2"], state: "populated" },
    read: { heading: { css: "h1", prop: "text" } },
    steps: [
      { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
      { id: "s2", do: "reload" },
      { id: "s3", do: "expect", read: "heading", matches: "^Tickets$" },
    ],
  };

  // Ledger entry strips trace and only verifies h1 (never touches ticket-status-badge for UC02)
  const strippedWalk = validEscalationWalk({
    read: { heading: { css: "h1", prop: "text" } },
    steps: [
      { id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } },
      { id: "s2", do: "reload" },
      { id: "s3", do: "expect", read: "heading", expectation: { read: "heading", state: "pass" } },
    ],
    expectations: [{ step: "s3", read: "heading", state: "pass" }],
  });
  delete strippedWalk.trace;

  const fx = makeHandoffFixture(dir, {
    experiences: [strippedWalk],
    stageExperiences: ["saved-escalation"],
    diskExperiences: { "saved-escalation": diskExp },
  });
  const out = runCli("check-handoff.js", fx.handoffFile, "--app");
  assert.strictEqual(out.code, 2);
  assert.ok(out.json.problems.some((p) => p.includes("stripped or altered trace")), `expected stripped trace error, got: ${out.json.problems.join("; ")}`);
  assert.ok(out.json.problems.some((p) => p.includes('use_case_id "UC02"') && p.includes("was not exercised")), `expected UC02 unexercised error, got: ${out.json.problems.join("; ")}`);
});

test("PF-3E: all four handoff bypass payloads exit 2", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3e-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Bypass 1: omit interface_contracts from handoff.json while trace.contract_file names a POST contract
  const omitContractFx = makeHandoffFixture(path.join(dir, "omit-contract"), {
    includeContractInHandoff: false,
    includePackInHandoff: false,
    experiences: [validEscalationWalk({
      trace: { contract_file: "interface-contract.json", operation_ids: ["TKT.001"], state: "populated" },
      steps: [{ id: "s1", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]' } }, { id: "s2", do: "expect", read: "status" }],
      expectations: [{ step: "s2", read: "status", state: "pass" }],
    })],
  });
  const out1 = runCli("check-handoff.js", omitContractFx.handoffFile, "--app");
  assert.strictEqual(out1.code, 2);
  assert.ok(out1.json.problems.some((p) => p.includes("write walk (TKT.001)") && p.includes("reload")), `expected write op enforcement without handoff.interface_contracts, got: ${out1.json.problems.join("; ")}`);

  // Bypass 2: experiences: [] in ledger.json
  const emptyLedgerFx = makeHandoffFixture(path.join(dir, "empty-ledger"), {
    experiences: [],
  });
  const out2 = runCli("check-handoff.js", emptyLedgerFx.handoffFile, "--app");
  assert.strictEqual(out2.code, 2);
  assert.ok(out2.json.problems.some((p) => p.includes('stage experience "ticket-escalation-populated" is missing')), `expected missing stage walk error, got: ${out2.json.problems.join("; ")}`);

  // Bypass 3: passive walk parked in handoff.ledgers[1]
  const secondLedgerFx = makeHandoffFixture(path.join(dir, "second-ledger"), {
    ledgers: ["ledger.json", "extra-ledger.json"],
    extraLedgers: {
      "extra-ledger.json": {
        run_id: "r2",
        experiences: [validEscalationWalk({
          name: "billing-populated",
          steps: [{ id: "s1", do: "shot" }],
          expectations: [],
        })],
      },
    },
  });
  const out3 = runCli("check-handoff.js", secondLedgerFx.handoffFile, "--app");
  assert.strictEqual(out3.code, 2);
  assert.ok(out3.json.problems.some((p) => p.includes("billing-populated") && p.includes("executed zero click, type, or select actions")), `expected second-ledger failure, got: ${out3.json.problems.join("; ")}`);

  // Bypass 4: passive walk in populated-ledger.json
  const namedLedgerFx = makeHandoffFixture(path.join(dir, "populated-ledger"), {
    ledgers: ["populated-ledger.json"],
    extraLedgers: {
      "populated-ledger.json": {
        run_id: "r3",
        experiences: [validEscalationWalk({
          steps: [{ id: "s1", do: "shot" }],
          expectations: [],
        })],
      },
    },
  });
  const out4 = runCli("check-handoff.js", namedLedgerFx.handoffFile, "--app");
  assert.strictEqual(out4.code, 2);
  assert.ok(out4.json.problems.some((p) => p.includes("ticket-escalation-populated") && p.includes("executed zero click, type, or select actions")), `expected populated-ledger failure, got: ${out4.json.problems.join("; ")}`);
});

test("PF-3F: check-handoff --app recomputes strict summarize and rejects proposed_issues and axe_violations", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pf3f-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Proposed budget overrun captured without --app
  const proposedFx = makeHandoffFixture(path.join(dir, "proposed-issue"), {
    experiences: [validEscalationWalk({
      status: "proposed",
      budget: { baseline: { clicks: 0 }, over: [{ metric: "clicks", baseline: 0, actual: 1 }] },
    })],
  });
  const out1 = runCli("check-handoff.js", proposedFx.handoffFile, "--app");
  assert.strictEqual(out1.code, 2);
  assert.ok(out1.json.problems.some((p) => p.includes("proposed_issues: 1")), `expected proposed_issues failure, got: ${out1.json.problems.join("; ")}`);

  // Axe violation captured without --app
  const axeFx = makeHandoffFixture(path.join(dir, "axe-issue"), {
    experiences: [validEscalationWalk({
      axe: [{ id: "label", impact: "critical", nodes: 1 }],
    })],
  });
  const out2 = runCli("check-handoff.js", axeFx.handoffFile, "--app");
  assert.strictEqual(out2.code, 2);
  assert.ok(out2.json.problems.some((p) => p.includes("axe_violations: 1")), `expected axe_violations failure, got: ${out2.json.problems.join("; ")}`);
});

test("PC-3G: positive read-only GET walk and write walk pass both experience.js --app and check-handoff.js --app", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-pc3g-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  let escalated = false;
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/api/escalate" && req.method === "POST") {
      escalated = true;
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ status: "Escalated" }));
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(`<!doctype html><html lang="en"><head><title>Tickets</title></head><body>
      <main>
        <h1>Tickets</h1>
        <ul data-testid="ticket-list"><li>Ticket #101</li></ul>
        <p data-testid="ticket-status-badge">${escalated ? "Escalated" : "Open"}</p>
        <button type="button" data-testid="escalate-ticket-btn" onclick="fetch('/api/escalate',{method:'POST'}).then(()=>{document.querySelector('[data-testid=ticket-status-badge]').textContent='Escalated'})">Escalate ticket</button>
      </main>
    </body></html>`);
  });
  t.after(() => server.close());
  const base = await listen(server);

  const contractFile = path.join(dir, "contracts", "interface-contract.json");
  const packFile = path.join(dir, "contracts", "verification-pack.json");
  const brandFile = path.join(dir, "brand.json");
  const funnelFile = path.join(dir, "funnels", "tickets.json");
  writeJson(contractFile, {
    ...sampleContractV1(),
    ui_hooks: {
      page: "/tickets",
      test_ids: { escalate_button: "escalate-ticket-btn", status_badge: "ticket-status-badge", ticket_list: "ticket-list" },
      required_labels: { escalate_button: "Escalate ticket", escalated_status: "Escalated" },
    },
  });
  writeJson(packFile, {
    _schema: "prd.verification-pack.v1",
    status: "design-seed",
    test_bindings: [
      { test_row_id: "TR-1", surface: "ui", operation_id: "TKT.001", ui_page: "/tickets", ui_test_id: "escalate-ticket-btn" },
      { test_row_id: "TR-2", surface: "ui", operation_id: "TKT.002", ui_page: "/tickets", ui_test_id: "ticket-list" },
    ],
    features: [
      {
        id: "VP.FT.ticket-escalation",
        slug: "ticket-escalation",
        use_case_ids: ["UC01", "UC02"],
        sub_features: [
          { id: "escalate-action", description: "Escalate ticket", use_case_ids: ["UC01"], test_row_ids: ["TR-1"], verdict: "NOT_YET_VERIFIED" },
          { id: "list-tickets", description: "List tickets", use_case_ids: ["UC02"], test_row_ids: ["TR-2"], verdict: "NOT_YET_VERIFIED" },
        ],
      },
    ],
  });
  writeJson(brandFile, { name: "synthetic" });
  writeJson(path.join(dir, "experiences", "tickets-get-populated.json"), {
    schema_version: 1,
    name: "tickets-get-populated",
    status: "proposed",
    goal: "Read seeded tickets list",
    path: "/tickets",
    coverage_type: "render_only",
    trace: { operation_ids: ["TKT.002"], use_case_ids: ["UC02"], tr_ids: ["TR-2"], state: "populated" },
    read: { list: { css: '[data-testid="ticket-list"]', prop: "text" } },
    steps: [{ id: "check-list", do: "expect", read: "list", matches: "Ticket #101" }],
  });
  writeJson(path.join(dir, "experiences", "ticket-escalation-populated.json"), {
    schema_version: 1,
    name: "ticket-escalation-populated",
    status: "proposed",
    goal: "Escalate ticket and confirm status persists after reload",
    path: "/tickets",
    coverage_type: "task_complete",
    trace: { operation_ids: ["TKT.001"], use_case_ids: ["UC01"], tr_ids: ["TR-1"], state: "populated" },
    read: { status: { css: '[data-testid="ticket-status-badge"]', prop: "text" } },
    steps: [
      { id: "click-escalate", do: "click", on: { css: '[data-testid="escalate-ticket-btn"]', label: "Escalate ticket" } },
      { id: "reload-page", do: "reload" },
      { id: "check-status", do: "expect", read: "status", matches: "^Escalated$" },
    ],
  });
  writeJson(funnelFile, {
    schema_version: 1,
    name: "tickets-app",
    goal: "List and escalate tickets.",
    surface: "app",
    stages: [{ id: "ticket-escalation", paths: ["/tickets"], experiences: ["tickets-get-populated", "ticket-escalation-populated"] }],
  });

  const outDir = path.join(dir, "out");
  const expRun = await runExperience([funnelFile, "--base", base, "--out", outDir, "--driver", "playwright", "--sizes", "desktop", "--themes", "light", "--app"]);
  assert.strictEqual(expRun.code, 0, `expected experience.js --app to pass: ${expRun.stderr}`);
  assert.strictEqual(expRun.ledger.result.ok, true);
  assert.strictEqual(expRun.ledger.result.axe_violations, 0);
  assert.strictEqual(expRun.ledger.result.proposed_issues, 0);

  const runDir = expRun.line.run_dir;
  writeJson(path.join(runDir, "stage-data.json"), { funnels: {} });
  writeJson(path.join(runDir, "windows.json"), []);
  writeJson(path.join(runDir, "findings.json"), []);
  const decisions = {
    review_id: expRun.ledger.review_id,
    decisions: expRun.ledger.experiences.flatMap((walk) =>
      walk.windows.flatMap((win) =>
        win.inventory.items.map((item) => ({
          action: "keep",
          state: { name: walk.name, size: walk.size, theme: walk.theme, visit_id: win.visit_id },
          targets: [{ id: item.id }],
          reason: "Verified app control.",
        }))
      )
    ),
  };
  writeJson(path.join(runDir, "decisions.json"), decisions);
  const handoffFile = path.join(runDir, "handoff.json");
  writeJson(handoffFile, {
    schema_version: 1,
    brand: "synthetic",
    brand_pack: brandFile,
    funnel: "tickets-app",
    funnel_file: funnelFile,
    stage: "ticket-escalation",
    run_dir: runDir,
    stage_data: "stage-data.json",
    ledgers: ["ledger.json"],
    windows: "windows.json",
    findings: "findings.json",
    picked: [],
    interface_contracts: [contractFile],
    verification_pack: packFile,
  });

  const checkOut = runCli("check-handoff.js", handoffFile, "--app");
  assert.strictEqual(checkOut.code, 0, `expected check-handoff.js --app to pass, got: ${checkOut.stdout} ${checkOut.stderr}`);
  assert.deepStrictEqual(checkOut.json.problems, []);
});
