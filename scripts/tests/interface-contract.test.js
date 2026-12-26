// Synthetic ticketing tests for interface-contract and verification-pack traceability across schemas, checkHandoff, and board rendering.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { test } = require("node:test");
const { schemaProblems } = require("../lib/load");
const { readInterfaceContract, readVerificationPack, traceProblems } = require("../lib/interface-contract");
const { checkHandoff } = require("../lib/contracts");
const { buildModel } = require("../lib/map-model");
const { renderPage } = require("../lib/map-render");

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}

function sampleContractV1() {
  return {
    contract_version: "1",
    story_ids: ["T1.1"],
    routes: [
      { operation_id: "TKT.001", method: "POST", path: "/v1/tickets/escalate", query_params: [], success_status: 200, error_statuses: [400, 409, 503] },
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

function samplePack() {
  return {
    _schema: "prd.verification-pack.v1",
    status: "design-seed",
    test_bindings: [{ test_row_id: "TR-1", surface: "ui", operation_id: "TKT.001", ui_page: "/tickets", ui_test_id: "escalate-ticket-btn" }],
    features: [
      {
        id: "VP.FT.ticket-escalation",
        slug: "ticket-escalation",
        use_case_ids: ["UC01"],
        sub_features: [{ id: "escalate-action", description: "Escalate ticket", test_row_ids: ["TR-1"], verdict: "NOT_YET_VERIFIED" }],
      },
    ],
  };
}

test("readInterfaceContract parses v1 and v2 contracts and rejects malformed test_ids", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-ic-test-"));
  const v1File = path.join(dir, "contract-v1.json");
  const v2File = path.join(dir, "contract-v2.json");
  const badFile = path.join(dir, "contract-bad.json");
  writeJson(v1File, sampleContractV1());
  writeJson(v2File, {
    _schema: "module-7c.interface-contract.v1",
    contract_version: "2",
    routes: [{ operation_id: "TKT.002", method: "GET", path: "/v1/tickets" }],
    ui_hooks: [{ page: "/tickets", test_ids: { list: "ticket-list" }, required_labels: { heading: "Tickets" } }],
  });
  const bad = sampleContractV1();
  bad.ui_hooks.test_ids.escalate_button = ".bad-selector";
  writeJson(badFile, bad);

  const r1 = readInterfaceContract(v1File);
  assert.deepStrictEqual(r1.problems, []);
  assert.ok(r1.contract.story_ids.has("T1.1"));
  assert.ok(r1.contract.operation_ids.has("TKT.001"));
  assert.ok(r1.contract.operation_ids.has("TKT.009"));
  assert.ok(r1.contract.ui_test_ids.has("escalate-ticket-btn"));

  const r2 = readInterfaceContract(v2File);
  assert.deepStrictEqual(r2.problems, []);
  assert.strictEqual(r2.contract.version, "2");
  assert.ok(r2.contract.ui_test_ids.has("ticket-list"));

  const rBad = readInterfaceContract(badFile);
  assert.strictEqual(rBad.contract, null);
  assert.ok(rBad.problems.some((p) => p.includes(".bad-selector")));
});

test("schemas accept optional trace metadata on funnel, experience, findings, and handoff", () => {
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

  assert.deepStrictEqual(
    schemaProblems("experience", {
      schema_version: 1,
      name: "ticket-escalation-populated",
      status: "proposed",
      goal: "Escalate a seeded ticket and see the updated status after reload.",
      path: "/tickets",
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

  assert.deepStrictEqual(
    schemaProblems("findings", [
      {
        code: "F1",
        funnel: "tickets-app",
        stage: "ticket-escalation",
        body: "hands",
        method: "heuristic-evaluation: 7 flexibility and efficiency",
        bucket: "ux problem",
        severity: 3,
        problem: "Escalate ticket button sits below the fold on mobile.",
        fix: "Move the action bar into the sticky header.",
        evidence: [{ kind: "measured", what: "ledger: scroll_px 920" }],
        story_ids: ["T1.1"],
        use_case_ids: ["UC01"],
        tr_ids: ["TR-1"],
        operation_id: "TKT.001",
        ui_hook: "escalate-ticket-btn",
      },
    ]),
    []
  );
});

test("traceProblems and checkHandoff reject undeclared story, operation, ui_hook, and TR IDs", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fe-trace-check-"));
  const contractFile = path.join(dir, "interface-contract.json");
  const packFile = path.join(dir, "verification-pack.json");
  const brandFile = path.join(dir, "brand.json");
  const funnelFile = path.join(dir, "funnel.json");
  const runDir = path.join(dir, "run");
  writeJson(contractFile, sampleContractV1());
  writeJson(packFile, samplePack());
  writeJson(brandFile, { name: "synthetic" });
  writeJson(funnelFile, {
    schema_version: 1,
    name: "tickets-app",
    goal: "Escalate a ticket.",
    surface: "app",
    stages: [{ id: "ticket-escalation", paths: ["/tickets"], experiences: ["ticket-escalation-populated"] }],
  });
  writeJson(path.join(runDir, "stage-data.json"), { funnels: {} });
  writeJson(path.join(runDir, "windows.json"), []);
  writeJson(path.join(runDir, "ledger.json"), {
    schema_version: 1,
    run_id: "r1",
    started: "2026-01-01T00:00:00Z",
    base: "http://127.0.0.1:3000",
    driver: { tool: "playwright", version: "1.0", from: "project", launches: 1 },
    experiences: [],
  });
  const baseFinding = {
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
  };
  writeJson(path.join(runDir, "findings.json"), [baseFinding]);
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

  const ok = checkHandoff(handoffFile, { app: true });
  assert.strictEqual(ok.ok, true, `expected valid handoff, got: ${ok.problems.join("; ")}`);

  const badProblems = traceProblems({
    findings: [{ ...baseFinding, story_ids: ["T9.9"], operation_id: "TKT.999", ui_hook: "ghost-btn", tr_ids: ["TR-99"], use_case_ids: ["UC99"] }],
    contractFiles: [contractFile],
    packFile,
  });
  assert.strictEqual(badProblems.length, 5, `expected 5 mismatch errors, got: ${badProblems.join("; ")}`);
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
  const finding = {
    code: "F1",
    funnel: "tickets-app",
    stage: "ticket-escalation",
    body: "hands",
    method: "heuristic-evaluation: 7 flexibility and efficiency",
    bucket: "ux problem",
    severity: 3,
    problem: "Button below fold.",
    fix: "Move button up.",
    evidence: [{ kind: "measured", what: "ledger: scroll_px 920" }],
    story_ids: ["T1.1"],
    tr_ids: ["TR-1"],
    operation_id: "TKT.001",
    ui_hook: "escalate-ticket-btn",
  };
  const modelWith = buildModel({ ledger, stageData: null, funnels, findings: [finding], app: true });
  const htmlWith = renderPage({ model: modelWith, windows: [], title: "Board", withFindings: true });
  assert.ok(htmlWith.includes("<th>Story / Op</th>"));
  assert.ok(htmlWith.includes("T1.1 · TR-1 · TKT.001 · #escalate-ticket-btn"));
  assert.ok(htmlWith.includes("Trace: T1.1 · TR-1"));

  const plainFinding = { ...finding };
  delete plainFinding.story_ids;
  delete plainFinding.tr_ids;
  delete plainFinding.operation_id;
  delete plainFinding.ui_hook;
  const plainFunnel = [{ ...funnels[0], stages: [{ id: "ticket-escalation", label: "Escalate", paths: ["/tickets"], experiences: [] }] }];
  const modelPlain = buildModel({ ledger, stageData: null, funnels: plainFunnel, findings: [plainFinding], app: true });
  const htmlPlain = renderPage({ model: modelPlain, windows: [], title: "Board", withFindings: true });
  assert.ok(!htmlPlain.includes("<th>Story / Op</th>"));
  assert.ok(!htmlPlain.includes("Trace:"));
});
