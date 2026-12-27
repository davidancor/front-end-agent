// Checks on the three contract schemas, lib/contracts.js, and the two checkers. Samples are built inline and nothing opens a browser.
// node tests/contract-checks.js runs them alone. run-fixture.js runs the same list.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { BODIES } = require("../lib/journey-words");
const { SMALL_SAMPLE, findingsProblems, stageDataProblems, checkHandoff } = require("../lib/contracts");
const { stripHtml } = require("../lib/map-cards");

const SCRIPTS = path.join(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixture");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const fixture = (name) => readJson(path.join(FIXTURE, name));
const schema = (kind) => readJson(path.join(SCRIPTS, "schemas", `${kind}.schema.json`));
const text = (problems) => problems.join(" | ");

const finding = (more = {}) => ({
  code: "F1",
  body: "hands",
  method: "heuristic-evaluation: 7 flexibility and efficiency",
  bucket: "ux problem",
  severity: 2,
  problem: "The lead button sits 2.6 screens down on a phone",
  fix: "Put a lead button directly under the result",
  evidence: [{ kind: "measured", what: "ledger: calculator-to-lead-form, phone dark, scroll_px 2,084" }],
  ...more,
});

const without = (object, key) => {
  const { [key]: dropped, ...rest } = object;
  return rest;
};

// Findings

function verifyFindingsAccepted() {
  assert.deepStrictEqual(findingsProblems(fixture("findings.json")), [], "the fixture findings pass");
  assert.deepStrictEqual(findingsProblems({ findings: [finding()] }), [], "a file shaped { findings } is unwrapped like map-page.js does");
  assert.deepStrictEqual(findingsProblems([]), [], "a review with no finding passes");
  const full = finding({ funnel: "calculator", stage: "lead-click", lens: "effort", window: "result", file: "src/Calc.tsx", impact: "no visitor data", effort: "S", skill: "better-layout", guard: "a timer was removed" });
  assert.deepStrictEqual(findingsProblems([full]), [], `every field of the example in improve-ui/SKILL.md and rank.md passes: ${text(findingsProblems([full]))}`);
}

function verifyFindingsRequired() {
  for (const field of ["code", "body", "method", "bucket", "severity", "problem", "fix", "evidence"]) {
    const problems = text(findingsProblems([finding(), without(finding({ code: "F2" }), field)]));
    assert.ok(problems.includes(`${field} is required`), `a finding with no ${field} is refused: ${problems}`);
    assert.ok(problems.includes("finding 1"), `the problem names the finding's place: ${problems}`);
  }
}

function verifyFindingsValues() {
  const refused = (more, word) => {
    const problems = text(findingsProblems([finding(more)]));
    assert.ok(problems.includes(word), `${JSON.stringify(more)} is refused with ${word}: ${problems}`);
  };
  refused({ body: "ears" }, "body");
  refused({ bucket: "nice to have" }, "bucket");
  [5, -1, 2.5, "3"].forEach((severity) => refused({ severity }, "severity"));
  refused({ effort: "XL" }, "effort");
  ["f1", "F0", "1", ""].forEach((code) => refused({ code }, "code"));
  refused({ method: "  " }, "method");
  refused({ problem: "" }, "problem");
  refused({ fix: "" }, "fix");
  refused({ colour: "red" }, "colour is not allowed");
  [0, 1, 2, 3, 4].forEach((severity) => assert.deepStrictEqual(findingsProblems([finding({ severity })]), [], `severity ${severity} passes`));
}

function verifyFindingsEvidence() {
  const withEvidence = (evidence) => text(findingsProblems([finding({ evidence })]));
  assert.ok(withEvidence([]).includes("evidence"), "no evidence is refused");
  const noProof = withEvidence([{ kind: "inferred", what: "no message appears on the page" }, { kind: "reference", what: "DESIGN.md Button lg" }]);
  assert.ok(noProof.includes("one line of kind measured, or one line whose what names a screenshot file"), `inferred and reference lines alone are refused in plain words: ${noProof}`);
  assert.strictEqual(withEvidence([{ kind: "inferred", what: "the phone shot: result-landing.png shows the button below the fold" }]), "", "a line that names a screenshot file counts");
  assert.strictEqual(withEvidence([{ kind: "inferred", what: "guess" }, { kind: "measured", what: "ledger.json: s2" }]), "", "one measured line among others counts");
  assert.ok(withEvidence([{ kind: "screenshot", what: "result.png" }]).includes("kind"), "there is no fourth kind");
  assert.ok(withEvidence([{ kind: "measured" }]).includes("what is required"), "a line with no what is refused");
  assert.ok(withEvidence([{ kind: "measured", what: "ledger.json", extra: 1 }]).includes("extra is not allowed"), "a line with an unknown key is refused");
}

function verifyFindingsShape() {
  assert.ok(text(findingsProblems([finding(), finding({ problem: "A second one" })])).includes("code F1 is used by more than one finding"), "a repeated code is refused");
  assert.ok(text(findingsProblems({ note: "no list here" })).includes("must be array"), "an object with no findings list is refused");
  assert.ok(text(findingsProblems("F1")).includes("must be array"), "a string is refused");
}

function bucketsInRank() {
  const row = fs.readFileSync(path.join(SCRIPTS, "..", "skills", "improve-ui", "rank.md"), "utf8").split("\n").find((line) => line.startsWith("| `bucket` |"));
  assert.ok(row, "rank.md has a table row that starts with | `bucket` |");
  return [...row.split("|")[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
}

function verifyEnumsMatch() {
  const properties = schema("findings").definitions.finding.properties;
  assert.deepStrictEqual(properties.body.enum, BODIES, "the body values are the BODIES of lib/journey-words.js");
  assert.deepStrictEqual(properties.bucket.enum, bucketsInRank(), "the bucket values are the five in the rank.md table");
  assert.strictEqual(properties.code.pattern, schema("handoff").properties.picked.items.pattern, "findings and handoff read a code the same way");
}

// Stage data

const observation = (more = {}) => ({ source: "ga4", unit: "sessions", count: 42, period: { start: "2026-01-01", end: "2026-01-07" }, ...more });
const stageData = (observations, more = {}) => ({ funnels: { calculator: { stages: [{ id: "arrive", observations, errors: [], recordings: [] }], drop_off: [] } }, ...more });

// Synthetic context for a stage with no matched observations and one page with event counts.
const FIXTURE_CONTEXT = {
  scope: "Three catalog pages",
  selection: "User named these pages and selected the visual problems",
  observed: { source: "ga4", unit: "events", page_view: 1, directory_filter: 1, path: "/products/desk-lamps", period: { start: "2026-01-01", end: "2026-01-07" }, raw: "ga4-catalog.json", note: "small sample; hostname filtered" },
  limits: "No matched lead-click observations. No drop-off or conversion conclusion.",
};

function verifyStageDataAccepted() {
  assert.deepStrictEqual(stageDataProblems(fixture("stage-data.json")), [], "the fixture stage data passes");
  const readme = {
    doors: [{ path: "/", sessions: 90, users: 74, period: { start: "2026-09-06", end: "2026-10-03" } }, { path: "/a", sessions: 17, users: 3, suspect: true }],
    funnels: { calculator: { stages: [{ id: "arrive", observations: [observation({ by_device: { phone: 32, desktop: 23, tablet: 1 }, by_path: { "/tools/a": 12 }, raw: "ga4-stages.json", note: "" })], errors: [], recordings: [] }], drop_off: [{ from: "arrive", to: "use", value: null, why: "sessions against events" }] } },
  };
  assert.deepStrictEqual(stageDataProblems(readme), [], "the example in funnels/sources/README.md passes");
  assert.deepStrictEqual(stageDataProblems({ doors: [], funnels: { "get-matched": { stages: [{ id: "lead-click", observations: [], errors: [], recordings: [] }], drop_off: [] } }, context: FIXTURE_CONTEXT }), [], "the catalog run, a stage with no observations and a context, passes");
  assert.deepStrictEqual(stageDataProblems({ funnels: {} }), [], "a run with no visitor data is a file with no funnels");
}

function verifyStageDataSources() {
  const ok = (o) => assert.deepStrictEqual(stageDataProblems(stageData([o])), [], `${JSON.stringify(o)} passes: ${text(stageDataProblems(stageData([o])))}`);
  ok(observation({ period: null, note: "period unknown" }));
  ok(observation({ period: "3 days", count: SMALL_SAMPLE, note: "" }));
  ok(observation({ source: "file:leads.csv", unit: "sessions with dead clicks", of: 400 }));
  const sentry = stageData([]);
  sentry.funnels.calculator.stages[0].errors = [{ stage: "submit", title: "TypeError: cannot read id", count: 14, users: 9, last_seen: "2026-10-03", url: "https://sentry.io/x" }];
  sentry.funnels.calculator.stages[0].recordings = [{ id: "r1", stage: "arrive", line: "He scrolled past the button" }];
  assert.deepStrictEqual(stageDataProblems(sentry), [], "an error entry from sentry.md and a recording pass");
}

function verifyStageDataRefused() {
  const refused = (data, word) => {
    const problems = text(stageDataProblems(data));
    assert.ok(problems.includes(word), `refused with ${word}: ${problems}`);
  };
  refused({}, "funnels is required");
  refused({ funnels: {}, extra: 1 }, "extra is not allowed");
  refused({ funnels: { "Bad Name": { stages: [], drop_off: [] } } }, "funnels");
  refused({ funnels: { a: { stages: [] } } }, "drop_off is required");
  refused(stageData([without(observation(), "count")]), "count is required");
  refused(stageData([without(observation(), "unit")]), "unit is required");
  refused(stageData([without(observation(), "period")]), "period is required");
  refused(stageData([observation({ count: -1 })]), "count");
  refused(stageData([observation({ count: 1.5 })]), "count");
  refused(stageData([observation({ count: "42" })]), "count");
  refused(stageData([observation({ period: { start: "Sept 20", end: "2026-01-07" } })]), "period");
  refused(stageData([observation({ period: 5 })]), "period");
  refused(stageData([observation({ by_device: { phone: "many" } })]), "by_device");
  refused(stageData([observation({ guess: 10 })]), "guess is not allowed");
  refused(stageData([observation()], { doors: [{ path: "/" }] }), "sessions is required");
  const noId = stageData([]);
  delete noId.funnels.calculator.stages[0].id;
  refused(noId, "id is required");
}

function verifyDropOff() {
  const withDrop = (drop) => ({ funnels: { a: { stages: [], drop_off: [drop] } } });
  assert.deepStrictEqual(stageDataProblems(withDrop({ from: "a", to: "b", value: 0.5, why: "4 starts and 2 submits" })), [], "a fraction passes");
  assert.deepStrictEqual(stageDataProblems(withDrop({ from: "a", to: "b", value: 0, why: "none left" })), [], "0 passes");
  assert.deepStrictEqual(stageDataProblems(withDrop({ from: "a", to: "b", value: null, why: "units differ" })), [], "null with a reason passes");
  assert.ok(text(stageDataProblems(withDrop({ from: "a", to: "b", value: 50, why: "percent" }))).includes("value"), "a percent is refused, the value is a fraction");
  assert.ok(text(stageDataProblems(withDrop({ from: "a", to: "b", value: null }))).includes("why is required"), "a drop with no reason is refused");
}

function verifyContext() {
  const refused = (context, word) => assert.ok(text(stageDataProblems({ funnels: {}, context })).includes(word), `context refused with ${word}`);
  refused(without(FIXTURE_CONTEXT, "limits"), "limits is required");
  refused(without(FIXTURE_CONTEXT, "scope"), "scope is required");
  refused({ ...FIXTURE_CONTEXT, verdict: "grow" }, "verdict is not allowed");
  refused({ ...FIXTURE_CONTEXT, observed: { ...FIXTURE_CONTEXT.observed, page_view: "one" } }, "page_view");
  refused({ ...FIXTURE_CONTEXT, observed: without(FIXTURE_CONTEXT.observed, "source") }, "source is required");
}

function verifySmallSample() {
  const rule = (observations) => text(stageDataProblems(stageData(observations)));
  const below = SMALL_SAMPLE - 1;
  assert.ok(rule([observation({ count: below })]).includes(`counts ${below}, under ${SMALL_SAMPLE}`), "a count under the floor with no note is refused");
  assert.ok(rule([observation({ count: below, note: "scroll depth 40 percent" })]).includes("small sample"), "a note that does not say it is refused");
  assert.strictEqual(rule([observation({ count: below, note: "Small sample" })]), "", "the note passes in any case");
  assert.strictEqual(rule([observation({ count: below, note: "period unknown; small sample; hostname filtered" })]), "", "the note may sit among others");
  assert.strictEqual(rule([observation({ count: SMALL_SAMPLE })]), "", "a count at the floor needs no note");
  assert.ok(rule([observation(), observation({ unit: "events", count: 0 })]).includes("/observations/1"), "the problem names the observation");
  const context = (observed) => text(stageDataProblems({ funnels: {}, context: { ...FIXTURE_CONTEXT, observed: { ...FIXTURE_CONTEXT.observed, ...observed } } }));
  assert.ok(context({ note: "hostname filtered" }).includes("/context/observed/page_view counts 1"), "an event count in context.observed follows the same rule");
  assert.strictEqual(context({}), "", "the catalog note says small sample");
}

function verifyCardUsesFloor() {
  const card = (count) => ({ n: 1, label: "Arrive", story: [], observations: [{ count, unit: "visits", period: "2026-01-01 to 2026-01-07", bar: 100 }], walked: false, noWalks: true, problems: [], flags: [], findings: [], after: null });
  assert.ok(stripHtml([card(SMALL_SAMPLE - 1)]).includes("small sample"), "the journey page flags a count under the floor");
  assert.ok(!stripHtml([card(SMALL_SAMPLE)]).includes("small sample"), "and none at the floor");
}

// The checkers

const run = (script, ...args) => {
  const out = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { encoding: "utf8" });
  const lines = out.stdout.trim().split("\n").filter(Boolean);
  assert.strictEqual(lines.length, 1, `${script} prints one line, stdout: ${out.stdout}, stderr: ${out.stderr}`);
  return { code: out.status, ...JSON.parse(lines[0]) };
};

function withWork(fn) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-contract-"));
  try {
    return fn(work);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function verifyFindingsChecker() {
  withWork((work) => {
    const good = run("check-findings.js", path.join(FIXTURE, "findings.json"));
    assert.deepStrictEqual(good, { code: 0, ok: true, count: 2, problems: [] }, "the fixture passes with exit 0");
    const bad = path.join(work, "findings.json");
    fs.writeFileSync(bad, JSON.stringify([finding(), finding({ code: "F2", body: "ears" })]));
    const refused = run("check-findings.js", bad);
    assert.strictEqual(refused.code, 2, "an invalid list exits 2");
    assert.deepStrictEqual([refused.ok, refused.count], [false, 2], "and still counts the findings");
    assert.ok(refused.problems[0].includes("finding 1 (F2): body"), `the problem names the finding: ${refused.problems}`);
    fs.writeFileSync(bad, "[{");
    const broken = run("check-findings.js", bad);
    assert.ok(broken.code === 2 && broken.problems[0].includes("cannot read as JSON"), `broken JSON exits 2: ${broken.problems}`);
    assert.strictEqual(run("check-findings.js", path.join(work, "none.json")).code, 2, "a missing file exits 2");
    const usage = run("check-findings.js");
    assert.ok(usage.code === 2 && usage.problems[0].startsWith("usage:"), "no argument exits 2 with the usage line");
  });
}

// A run folder the way improve-ui leaves it, with a valid handoff.json.
function makeRun(work, handoff = {}) {
  const dir = fs.mkdtempSync(path.join(work, "run-"));
  fs.copyFileSync(path.join(FIXTURE, "stage-data.json"), path.join(dir, "stage-data.json"));
  fs.copyFileSync(path.join(FIXTURE, "findings.json"), path.join(dir, "findings.json"));
  fs.mkdirSync(path.join(dir, "rivals", "r1"), { recursive: true });
  for (const name of ["ledger.json", "rivals/r1/ledger.json", "windows.json"]) fs.writeFileSync(path.join(dir, name), "{}");
  const full = {
    schema_version: 1,
    brand: "fixture",
    brand_pack: path.join(FIXTURE, "customer.json"),
    funnel: "fixture",
    funnel_file: path.join(FIXTURE, "verify-fixture", "funnels", "fixture.json"),
    stage: "enter",
    run_dir: dir,
    stage_data: "stage-data.json",
    ledgers: ["ledger.json", "rivals/r1/ledger.json"],
    windows: "windows.json",
    findings: "findings.json",
    picked: [],
    ...handoff,
  };
  const file = path.join(dir, "handoff.json");
  fs.writeFileSync(file, JSON.stringify(full));
  return { dir, file, full };
}

const handoffText = (work, change) => {
  const { file, full } = makeRun(work);
  const next = change(full) || full;
  fs.writeFileSync(file, JSON.stringify(next));
  return text(checkHandoff(file).problems);
};

function verifyHandoffAccepted() {
  withWork((work) => {
    const { file, dir } = makeRun(work);
    assert.deepStrictEqual(checkHandoff(file), { ok: true, count: 2, problems: [] }, "a complete handoff passes");
    const cli = run("check-handoff.js", file);
    assert.deepStrictEqual(cli, { code: 0, ok: true, count: 2, problems: [] }, "the checker exits 0");
    assert.strictEqual(handoffText(work, (h) => ({ ...h, picked: [] })), "", "picked may be empty");
    fs.copyFileSync(path.join(dir, "windows.json"), path.join(dir, "..windows.json"));
    fs.writeFileSync(file, JSON.stringify({ ...readJson(file), windows: "..windows.json" }));
    assert.deepStrictEqual(checkHandoff(file).problems, [], "a file name that starts with two dots is not a .. part");
    fs.writeFileSync(file, JSON.stringify({ ...readJson(file), windows: "..nope.json" }));
    assert.ok(text(checkHandoff(file).problems).includes("windows names ..nope.json, which is not a file"), "and a missing one is reported, not skipped");
  });
}

function verifyHandoffRequired() {
  withWork((work) => {
    for (const field of Object.keys(makeRun(work).full)) {
      const problems = handoffText(work, (h) => without(h, field));
      assert.ok(problems.includes(`${field} is required`), `a handoff with no ${field} is refused: ${problems}`);
    }
  });
}

function verifyHandoffValues() {
  withWork((work) => {
    const refused = (change, word) => {
      const problems = handoffText(work, change);
      assert.ok(problems.includes(word), `refused with ${word}: ${problems}`);
    };
    refused((h) => ({ ...h, schema_version: 2 }), "schema_version");
    refused((h) => ({ ...h, cro: "unsupported handoff field" }), "cro is not allowed");
    refused((h) => ({ ...h, picked: ["f1"] }), "picked");
    refused((h) => ({ ...h, picked: ["F1", "F1"] }), "picked");
    refused((h) => ({ ...h, ledgers: [] }), "ledgers");
    refused((h) => ({ ...h, brand_pack: "brands/acme.json" }), "brand_pack");
    refused((h) => ({ ...h, funnel_file: "funnels/main.json" }), "funnel_file");
    refused((h) => ({ ...h, run_dir: ".verify/front-end/x" }), "run_dir");
    refused((h) => ({ ...h, funnel: "Not A Name" }), "funnel");
    refused((h) => ({ ...h, picked: ["F9"] }), "picked F9 is not the code of a finding in findings.json");
  });
}

function verifyHandoffPaths() {
  withWork((work) => {
    const refused = (change, word) => {
      const problems = handoffText(work, change);
      assert.ok(problems.includes(word), `refused with ${word}: ${problems}`);
    };
    refused((h) => ({ ...h, stage_data: "../stage-data.json" }), "stage_data");
    refused((h) => ({ ...h, stage_data: "rivals/../../stage-data.json" }), "stage_data");
    refused((h) => ({ ...h, windows: "/etc/hosts" }), "windows");
    refused((h) => ({ ...h, ledgers: ["ledger.json", "../ledger.json"] }), "ledgers/1");
    refused((h) => ({ ...h, findings: ".." }), "findings");
    refused((h) => ({ ...h, stage_data: "missing.json" }), "stage_data names missing.json, which is not a file");
    refused((h) => ({ ...h, ledgers: ["ledger.json", "rivals/r2/ledger.json"] }), "ledgers/1 names rivals/r2/ledger.json, which is not a file");
    refused((h) => ({ ...h, windows: "nope.json" }), "windows names nope.json");
    refused((h) => ({ ...h, windows: "." }), "windows names ., which is not a file");
    refused((h) => ({ ...h, ledgers: ["ledger.json", "rivals"] }), "ledgers/1 names rivals, which is not a file");
    refused((h) => ({ ...h, findings: "nope.json" }), "findings names nope.json");
    refused((h) => ({ ...h, brand_pack: path.join(work, "no-pack.json") }), "brand_pack names");
    refused((h) => ({ ...h, funnel_file: path.join(work, "no-funnel.json") }), "funnel_file names");
    refused((h) => ({ ...h, run_dir: work }), "this file is in");
    refused((h) => ({ ...h, run_dir: path.join(work, "gone") }), "is not a folder");
  });
}

function verifyHandoffContent() {
  withWork((work) => {
    const run1 = makeRun(work);
    fs.writeFileSync(path.join(run1.dir, "stage-data.json"), JSON.stringify(stageData([observation({ count: 3 })])));
    assert.ok(text(checkHandoff(run1.file).problems).includes("stage_data: /funnels/calculator/stages/0/observations/0 counts 3"), "a stage_data file that breaks the small-sample rule fails the handoff");
    const run2 = makeRun(work);
    fs.writeFileSync(path.join(run2.dir, "findings.json"), JSON.stringify([finding({ body: "ears" })]));
    const problems = checkHandoff(run2.file).problems;
    assert.ok(text(problems).includes("findings: finding 0 (F1): body"), `a findings file that fails its schema fails the handoff: ${text(problems)}`);
    const run3 = makeRun(work);
    fs.writeFileSync(path.join(run3.dir, "findings.json"), "not json");
    assert.ok(text(checkHandoff(run3.file).problems).includes("findings: ") && text(checkHandoff(run3.file).problems).includes("cannot read as JSON"), "a findings file that is not JSON fails the handoff");
  });
}

function verifyHandoffChecker() {
  withWork((work) => {
    const { file, full } = makeRun(work);
    fs.writeFileSync(file, JSON.stringify(without(full, "picked")));
    const refused = run("check-handoff.js", file);
    assert.strictEqual(refused.code, 2, "an invalid handoff exits 2");
    assert.ok(refused.problems.some((p) => p.includes("picked is required")), `the problem names the field: ${refused.problems}`);
    assert.strictEqual(refused.count, 2, "count is the number of findings in the findings file");
    fs.writeFileSync(file, "{");
    assert.strictEqual(run("check-handoff.js", file).code, 2, "broken JSON exits 2");
    assert.strictEqual(run("check-handoff.js").code, 2, "no argument exits 2");
    const badFlag = run("check-handoff.js", file, "--bogus");
    assert.strictEqual(badFlag.code, 2, "unknown flag exits 2");
    assert.ok(badFlag.problems[0].startsWith("usage:") && badFlag.problems.some((p) => p.includes("--bogus")), `unknown flag includes usage and parseArgs message: ${badFlag.problems}`);
  });
}

function verifyHandoffWalkGates() {
  withWork((work) => {
    const { dir, file } = makeRun(work);
    const funnelFile = path.join(dir, "app-funnel.json");
    fs.writeFileSync(funnelFile, JSON.stringify({
      schema_version: 1,
      name: "app-flow",
      goal: "Complete an app task",
      surface: "app",
      stages: [{ id: "enter", paths: ["/app"], experiences: ["task-populated"] }],
    }));
    const handoff = { ...readJson(file), funnel: "app-flow", funnel_file: funnelFile };
    fs.writeFileSync(file, JSON.stringify(handoff));
    fs.writeFileSync(path.join(dir, "ledger.json"), JSON.stringify({ run_id: "r1", experiences: [] }));
    const missingWalk = run("check-handoff.js", file, "--app");
    assert.strictEqual(missingWalk.code, 2, "empty experiences on an app stage exits 2");
    assert.ok(missingWalk.problems.some((p) => p.includes('stage experience "task-populated" is missing')), `got: ${missingWalk.problems}`);

    fs.writeFileSync(path.join(dir, "ledger.json"), JSON.stringify({
      run_id: "r1",
      experiences: [{ name: "task-populated", status: "approved", size: "desktop", theme: "dark", steps: [{ id: "s1", do: "shot" }], expectations: [], budget: { baseline: {}, over: [] }, axe: [] }],
    }));
    const passiveWalk = run("check-handoff.js", file, "--app");
    assert.strictEqual(passiveWalk.code, 2, "passive -populated walk exits 2");
    assert.ok(passiveWalk.problems.some((p) => p.includes("executed zero click, type, or select actions")), `got: ${passiveWalk.problems}`);
  });
}

const checks = [
  ["findings: the fixture, the wrapped form, an empty review, and every field of the documented example pass", verifyFindingsAccepted],
  ["findings: each required field missing is refused, and the problem names the finding", verifyFindingsRequired],
  ["findings: a wrong body, bucket, severity, effort, code, blank text, or unknown key is refused", verifyFindingsValues],
  ["findings: evidence needs a measured line or a screenshot file, and has no fourth kind", verifyFindingsEvidence],
  ["findings: a repeated code, an object with no list, and a string are refused", verifyFindingsShape],
  ["findings: the schema's body values are BODIES and its bucket values are the rank.md five", verifyEnumsMatch],
  ["check-findings.js prints one JSON line and exits 0 on valid, 2 on invalid, broken, missing, or no argument", verifyFindingsChecker],
  ["stage data: the fixture, the README example, the catalog context, and a run with no data pass", verifyStageDataAccepted],
  ["stage data: a null period, a words period, a file source, an of count, an error entry, and a recording pass", verifyStageDataSources],
  ["stage data: a missing key, a wrong type, a bad date, and an unknown key are refused", verifyStageDataRefused],
  ["stage data: a drop-off value is a fraction or null, and always carries its reason", verifyDropOff],
  ["stage data: context needs scope and limits and reads event counts as integers", verifyContext],
  ["stage data: a count under the floor needs the note small sample, in observations and in context.observed", verifySmallSample],
  ["the journey page flags a count by the same floor that stage data uses", verifyCardUsesFloor],
  ["handoff: a complete handoff passes with exit 0, picked may be empty", verifyHandoffAccepted],
  ["handoff: each of the twelve keys missing is refused", verifyHandoffRequired],
  ["handoff: a wrong version, an extra key, a bad code, a relative brand pack, and a bad funnel name are refused", verifyHandoffValues],
  ["handoff: a run path that leaves run_dir, an absolute run path, or a missing file is refused", verifyHandoffPaths],
  ["handoff: a stage_data or findings file that fails its own check fails the handoff", verifyHandoffContent],
  ["check-handoff.js prints one JSON line and exits 0 on valid, 2 on invalid, broken, or no argument", verifyHandoffChecker],
  ["check-handoff.js enforces app stage walk presence and non-passive -populated actions", verifyHandoffWalkGates],
];

module.exports = { checks };

if (require.main === module) {
  let failed = 0;
  for (const [name, check] of checks) {
    try {
      check();
      console.log(`PASS ${name}`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}
