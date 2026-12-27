// node scripts/tests/cohort-checks.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { stageDataProblems } = require("../lib/contracts");
const { buildModel } = require("../lib/map-model");

const period = { start: "2026-12-01", end: "2026-12-07" };
const source = "file:oaf-tenant-api";
const raw = "aggregates.json";
const observation = { source, unit: "workspaces", period, raw, count: 100 };
const proof = {
  funnel: "review", from: "enter", to: "decide", source, unit: "workspaces", period,
  follow_up_days: 7, cutoff: "2026-12-15", entered: 100, completed: 80,
  method: "ordered-unique-eligible-subset",
};
const ledger = { run_id: "synthetic", started: "2026-12-20", experiences: [] };
const funnels = [{ name: "review", stages: [{ id: "enter", experiences: [] }, { id: "decide", experiences: [] }] }];

function stages(outcome = {}, value = 0.2) {
  return { funnels: { review: {
    stages: [
      { id: "enter", observations: [{ ...observation }] },
      { id: "decide", observations: [{ ...observation, count: 80, ...outcome }] },
    ],
    drop_off: [{ from: "enter", to: "decide", value, why: "Reported loss." }],
  } } };
}

const options = (record = proof) => ({ app: true, evidence: { raw, records: [record] } });
const after = (stageData, settings) =>
  buildModel({ ledger, stageData, funnels, findings: [], ...settings }).journeys[0].steps[0].after;

function rejects(data, settings, reason) {
  assert.match(stageDataProblems(data, settings).join("\n"), reason);
  const result = after(data, settings);
  assert.equal(result.left, null);
  assert.match(result.why, reason);
}

assert.deepEqual(stageDataProblems(stages(), options()), []);
assert.equal(after(stages(), options()).left, 20);
assert.deepEqual(stageDataProblems(stages({ count: 100 }, 0), options({ ...proof, completed: 100 })), []);
assert.equal(after(stages({ count: 100 }, 0), options({ ...proof, completed: 100 })).left, 0);
const c1v = stages({ source: "file:c1v-project-records", unit: "projects" });
Object.assign(c1v.funnels.review.stages[0].observations[0], { source: "file:c1v-project-records", unit: "projects" });
assert.equal(after(c1v, options({ ...proof, source: "file:c1v-project-records", unit: "projects" })).left, 20);

rejects(stages(), {}, /aggregate evidence/);
rejects(stages({ unit: "events" }, 0), options(), /unit/);
rejects(stages({ source: "ga4" }), options(), /source/);
rejects(stages({ period: { ...period, end: "2026-12-08" } }), options(), /dates/);
rejects(stages({ raw: "other.json" }), options(), /aggregate evidence/);
rejects(stages(), options({ ...proof, cutoff: "2026-12-14" }), /follow-up/);
rejects(stages(), options({ ...proof, method: "totals-only" }), /ordered unique subset/);
rejects(stages(), options({ ...proof, entities: ["example-entity"] }), /aggregate attestation/);
rejects(stages({ count: 110 }), options({ ...proof, completed: 110 }), /eligible counts/);
const zero = stages({ count: 0, note: "small sample" }, 0);
Object.assign(zero.funnels.review.stages[0].observations[0], { count: 0, note: "small sample" });
rejects(zero, options({ ...proof, entered: 0, completed: 0 }), /positive denominator/);
rejects(stages({}, 0), options(), /does not match/);
rejects(stages(), { app: true, evidence: { raw, records: [proof, proof] } }, /one aggregate/);

const empty = stages();
empty.funnels.review.stages[1].observations = [];
rejects(empty, options(), /one observation/);
const unknown = stages({ unit: "events" }, null);
assert.deepEqual(stageDataProblems(unknown, options()), []);
assert.deepEqual(after(unknown, options()), { left: null, why: "Reported loss." });
const publicData = stages({ unit: "events" });
publicData.funnels.review.stages[0].observations[0].source = "ga4";
publicData.funnels.review.stages[1].observations[0].source = "ga4";
assert.deepEqual(stageDataProblems(publicData), []);
assert.equal(after(publicData).left, 20);
rejects(publicData, { app: true }, /source/);

const evidenceDir = path.resolve(__dirname, "../../.verify");
fs.mkdirSync(evidenceDir, { recursive: true });
const runDir = fs.mkdtempSync(path.join(evidenceDir, `FE2-handoff-${new Date().toISOString().replace(/[:.]/g, "-")}-`));
try {
  const write = (name, data) => {
    const file = path.join(runDir, name);
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };
  const reviewId = "9e83a7ee-5855-4470-8df2-449e7383b573";
  fs.writeFileSync(path.join(runDir, "observation.txt"), "Decision action sits below the fold on desktop.\n");
  const currentLedger = {
    review_id: reviewId,
    run_id: "synthetic",
    started: "2026-12-20",
    experiences: [{
      name: "review-enter",
      status: "approved",
      size: "desktop",
      theme: "dark",
      coverage_type: "render_only",
      steps: [{ id: "s1", do: "shot" }],
      expectations: [],
      budget: { baseline: {}, over: [] },
      axe: [],
      windows: [{
        visit_id: "@arrival",
        n: 1,
        text: "Decide",
        shot: "observation.txt",
        inventory: { items: [{ id: "1.1.btn1", kind: "button", name: "Decide", text: "Decide" }], incomplete: [] },
        cost: { clicks: 0, keys: 0, scroll_px: 0 },
      }],
    }],
  };
  const state = { name: "review-enter", size: "desktop", theme: "dark", visit_id: "@arrival" };
  const change = "Move the action beside the review summary.";
  const decision = {
    action: "emphasize",
    code: "F1",
    state,
    targets: [{ id: "1.1.btn1" }],
    reason: "Decision action sits below the fold.",
    change,
    confidence: 95,
    evidence: {
      file: "observation.txt",
      observation: "Captured decision button below the fold.",
      scope: { action: "emphasize", state, targets: [{ id: "1.1.btn1" }], change },
      checks: { safeguards: "Preserves keyboard access.", attention: "Draws primary focus above the fold." },
    },
  };
  const findings = write("findings.json", [{
    code: "F1", body: "hands", method: "heuristic-evaluation", bucket: "ux problem", severity: 2,
    problem: "Decision action is below the fold.", fix: change,
    evidence: [{ kind: "measured", what: "Synthetic review ledger: one scroll to the action." }],
  }]);
  const handoff = write("handoff.json", {
    schema_version: 1, brand: "synthetic", brand_pack: write("brand.json", {}),
    funnel: "review", funnel_file: write("funnel.json", funnels[0]), stage: "enter", run_dir: runDir,
    stage_data: "stage-data.json", findings: "findings.json", windows: "windows.json",
    ledgers: ["ledger.json"], picked: ["F1"],
  });
  write("ledger.json", currentLedger);
  write("decisions.json", { review_id: reviewId, decisions: [decision] });
  write("windows.json", {});
  const cohortFile = write(raw, [proof]);
  const handoffCli = path.resolve(__dirname, "../check-handoff.js");
  const valid = { ok: true, count: 1, problems: [] };

  function runCli(label, cli, args, status, expected) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.ifError(result.error);
    console.log(`${label} (exit ${result.status})\n${result.stdout.trim()}`);
    assert.equal(result.status, status, result.stdout || result.stderr);
    const output = JSON.parse(result.stdout);
    if (expected instanceof RegExp) {
      assert.equal(output.ok, false);
      assert.match(output.problems.join("\n"), expected);
    } else {
      assert.deepEqual(output, expected);
    }
  }

  write("stage-data.json", stages());
  runCli("Findings with picked F1", path.resolve(__dirname, "../check-findings.js"), [findings], 0, valid);
  runCli("Matched numeric loss", handoffCli, [handoff, "--app", "--cohort-evidence", cohortFile], 0, valid);
  runCli("Evidence flag alone", handoffCli, ["--cohort-evidence", cohortFile, handoff], 0, valid);
  runCli("Numeric loss without evidence", handoffCli, [handoff, "--app"], 2, /aggregate evidence/);
  write(raw, [{ ...proof, method: "totals-only" }]);
  runCli("Unsupported numeric evidence", handoffCli, [handoff, "--app", "--cohort-evidence", cohortFile], 2, /ordered unique subset/);
  runCli("Missing value", handoffCli, [handoff, "--cohort-evidence", "--app"], 2, /^usage:/);
  write("stage-data.json", unknown);
  runCli("Unknown loss without evidence", handoffCli, [handoff, "--app"], 0, valid);
} finally {
  fs.rmSync(runDir, { recursive: true, force: true });
}

console.log("PASS matched cohort contracts, map, and handoff CLI");
