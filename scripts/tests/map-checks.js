// Journey page checks for run-fixture.js. They build pages from runs the fixture test already made.
// The loader guard checks in `extra` read files only, so they open no browser.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("node:child_process");
const H = require("./harness");
const { loadInput } = require("../lib/load");
const STAGE_PROPERTIES = require("../schemas/funnel.schema.json").properties.stages.items.properties;
const { VERDICTS, verdictOf } = require("../lib/ledger");
const { flagSentences } = require("../lib/journey-words");

const FIXTURE = path.join(__dirname, "fixture");
const FUNNELS = path.dirname(H.funnel("fixture"));
const STAGE_DATA = path.join(FIXTURE, "stage-data.json");
const FINDINGS = path.join(FIXTURE, "findings.json");
const CUSTOMER_JSON = path.join(FIXTURE, "customer.json");
const CUSTOMER_MD = path.join(FIXTURE, "customer.md");
const HEADLINE = "64 visits reached the weight page. 4 of them typed a weight. The button that asks for a match sits 2.6 screens down on a phone.";
const RECORD = "<details><summary>Technical record";

// Runs map-page.js and keeps the html it wrote, because a later build can overwrite the file.
async function build(runDir, extra, funnels = FUNNELS) {
  const run = await H.runScript("map-page.js", [runDir, "--funnels", funnels, ...extra]);
  if (run.code === 0) run.html = fs.readFileSync(JSON.parse(run.stdout.trim()).out, "utf8");
  return run;
}

// A funnel that names the failing run's three experiences, so the failed walk has a step card.
function failingFunnels(work) {
  const dir = path.join(work, "failing-verify", "funnels");
  fs.mkdirSync(dir, { recursive: true });
  const stages = [{ id: "arrive", paths: ["/"], experiences: ["empty-weight", "missing-element", "own-weight"] }];
  fs.writeFileSync(path.join(dir, "failing.json"), JSON.stringify({ schema_version: 1, name: "failing", goal: "A walk fails", surface: "website", stages }));
  return dir;
}

const BAD_FINDINGS = {
  noBody: (list) => delete list[1].body,
  noMethod: (list) => delete list[0].method,
  badBody: (list) => (list[1].body = "arms"),
};

async function rejectFindings(dir, work) {
  const rejected = {};
  for (const [name, edit] of Object.entries(BAD_FINDINGS)) {
    const list = JSON.parse(fs.readFileSync(FINDINGS, "utf8"));
    edit(list);
    const file = path.join(work, `${name}-findings.json`);
    fs.writeFileSync(file, JSON.stringify(list));
    rejected[name] = await H.runScript("map-page.js", [dir, "--funnels", FUNNELS, "--findings", file]);
  }
  return rejected;
}

const WEIGHT_BOX = { role: "spinbutton", name: "Weight" };
const TYPING = { do: "type", on: WEIGHT_BOX, text: "185" };
const CASING = { do: "cases", on: WEIGHT_BOX, min: 90, max: 700 };
const TEXT_TYPING = { do: "type", on: { role: "textbox", name: "Email" }, text: "abc" };
const GUARD_STAGES = [
  ["bare", [["bare-approved", "approved", TYPING]]],
  ["bare-proposed", [["bare-proposed", "proposed", TYPING]]],
  ["paired", [["paired-typer", "approved", TYPING], ["paired-cases", "approved", CASING]]],
  ["texty", [["texty-approved", "approved", TEXT_TYPING]]],
  ["elsewhere", [["elsewhere-typer", "approved", TYPING]]],
  ["cover", [["elsewhere-cases", "approved", CASING]]],
];

// One funnel whose stages cover each way a typed field can be covered or left bare.
function guardFunnel(work) {
  const root = path.join(work, "guard-verify");
  fs.mkdirSync(path.join(root, "funnels"), { recursive: true });
  fs.mkdirSync(path.join(root, "experiences"), { recursive: true });
  const stages = GUARD_STAGES.map(([id, members]) => {
    for (const [name, status, step] of members) {
      const exp = { schema_version: 1, name, status, goal: `Guard check ${name}`, path: "/", steps: [{ id: "s1", ...step }] };
      fs.writeFileSync(path.join(root, "experiences", `${name}.json`), JSON.stringify(exp));
    }
    return { id, paths: ["/"], experiences: members.map(([name]) => name) };
  });
  const file = path.join(root, "funnels", "guard.json");
  fs.writeFileSync(file, JSON.stringify({ schema_version: 1, name: "guard", goal: "Guard check", surface: "website", stages }));
  return file;
}

// The fixture funnels with arrive holding only own-weight. The real arrive also lists cases, which a run of the enter stage walks.
function unwalkedFunnels(work) {
  const dir = path.join(work, "partial-verify", "funnels");
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(H.funnel("proposed"), path.join(dir, "proposed.json"));
  const funnel = JSON.parse(fs.readFileSync(H.funnel("fixture"), "utf8"));
  funnel.stages[0].experiences = ["own-weight"];
  fs.writeFileSync(path.join(dir, "fixture.json"), JSON.stringify(funnel));
  return dir;
}

async function runGuard(work) {
  const guard = guardFunnel(work);
  const guardOut = path.join(work, "guard-out");
  const guardRun = await H.runScript("experience.js", [guard, "--base", "http://127.0.0.1:9", "--out", guardOut]);
  return { guard, guardOut, guardRun };
}

const LIGHT_DRIFT = "The light page writes a second weight";

// The failing run's ledger plus a light walk of own-weight whose second expectation drifted. The dark walk, the one the page prefers, passes.
async function variantPage(failingRun, work) {
  const dir = path.join(work, "variant-run");
  fs.mkdirSync(dir);
  const ledger = JSON.parse(fs.readFileSync(path.join(failingRun.line.run_dir, "ledger.json"), "utf8"));
  const light = JSON.parse(JSON.stringify(ledger.experiences.find((e) => e.name === "own-weight")));
  light.theme = "light";
  Object.assign(light.expectations[1], { state: "drifted", today_is: LIGHT_DRIFT });
  ledger.experiences.push(light);
  fs.writeFileSync(path.join(dir, "ledger.json"), JSON.stringify(ledger));
  return build(dir, [], failingFunnels(work));
}

async function buildPages({ funnelRun, stageRun, proposedRun, failingRun, work }) {
  const dir = funnelRun.line.run_dir;
  const noData = await build(dir, []);
  fs.copyFileSync(STAGE_DATA, path.join(dir, "stage-data.json"));
  const journey = await build(dir, ["--customer", CUSTOMER_JSON, "--headline", HEADLINE]);
  const historical = path.join(work, "historical-board");
  fs.mkdirSync(historical);
  const { experiences, review_id: _review, ...ledger } = JSON.parse(fs.readFileSync(path.join(dir, "ledger.json"), "utf8"));
  ledger.experiences = experiences.map((walk) => ({ ...walk, windows: walk.windows.map(({ inventory: _inventory, visit_id: _visit, ...window }) => window) }));
  fs.writeFileSync(path.join(historical, "ledger.json"), JSON.stringify(ledger));
  fs.copyFileSync(STAGE_DATA, path.join(historical, "stage-data.json"));
  const board = await build(historical, ["--customer", CUSTOMER_MD, "--findings", FINDINGS]);
  const data = JSON.parse(fs.readFileSync(STAGE_DATA, "utf8"));
  delete data.funnels["proposed-funnel"];
  fs.writeFileSync(path.join(dir, "stage-data.json"), JSON.stringify(data));
  const oneEntry = await build(dir, []);
  const partial = await build(stageRun.line.run_dir, [], unwalkedFunnels(work));
  const proposed = await build(proposedRun.line.run_dir, []);
  const failed = await build(failingRun.line.run_dir, [], failingFunnels(work));
  const variant = await variantPage(failingRun, work);
  const noLedger = await H.runScript("map-page.js", [fs.mkdtempSync(path.join(work, "empty-")), "--funnels", FUNNELS]);
  const rejected = await rejectFindings(historical, work);
  const guard = await runGuard(work);
  return { dir, historical, noData, journey, board, oneEntry, partial, proposed, failed, variant, noLedger, rejected, ...guard };
}

function line(run) {
  assert.strictEqual(run.code, 0, `exit code, stderr: ${run.stderr.trim()}`);
  const lines = run.stdout.trim().split("\n");
  assert.strictEqual(lines.length, 1, "one JSON line on stdout");
  return JSON.parse(lines[0]);
}

const plainPart = (html) => html.split(RECORD)[0];
const recordPart = (html) => html.split(RECORD)[1];
const section = (html, name) => html.split("<h2>").find((part) => part.startsWith(name)) || assert.fail(`no section for ${name}`);
const cards = (html) => html.split("<div class='stage'>").slice(1).map((c) => c.split("<div class='arrow'>")[0].split("<div class='walk'>")[0]);

function verifyJourney({ journey, dir }) {
  const out = line(journey);
  assert.deepStrictEqual(Object.keys(out), ["out", "funnels", "stages", "findings"]);
  assert.deepStrictEqual([out.funnels, out.stages, out.findings], [2, 4, 0]);
  assert.strictEqual(out.out, path.join(dir, "journey.html"), "no findings writes journey.html");
  assert.ok(!fs.existsSync(path.join(dir, "map.html")), "map.html is no longer written");
  const html = journey.html;
  const wanted = ["Lands on the weight page", "visits", "The page shows the weight he typed.", "Problem", "What you are approving", HEADLINE.split(". ")[0],
    "Journey 1 (the main one): Asking for a match", "It leads into the journey &quot;Asking for a match&quot;", "Saved walks", "Pat Example, 41, Dayton.", "Numbers change without a reason", "Source: the fixture brand file"];
  for (const text of wanted) assert.ok(html.includes(text), `the page holds: ${text}`);
  assert.ok(html.indexOf("<p class='lead'>") < html.indexOf("The customer, from your brand files"), "the headline comes before the customer");
  assert.ok(html.includes("When the weight box is empty, the page asks for a weight from 90 to 700."), "a should sentence is shown");
  assert.ok(html.includes("It says nothing.") && html.includes("Problem F1"), "a problem row shows what happens today and its code");
  assert.ok(html.includes("is small to tap") && html.includes("zooms the page"), "flags read as plain sentences");
  assert.ok(!html.includes("<script") && !/(src|href)="https?:/.test(html), "no scripts, no external requests");
  assert.ok(!html.includes("loading='lazy'") && !html.includes('loading="lazy"'), "images are never lazy-loaded");
}

function verifyWords({ journey, board }) {
  for (const [name, html] of [["journey", journey.html], ["board", board.html]]) {
    const plain = plainPart(html);
    for (const word of ["sessions", "page_view", "drifted", "^90$", "^$"]) assert.ok(!plain.includes(word), `${name}: "${word}" stays inside the technical record`);
    assert.ok(!/\bs[0-9]\b/.test(plain.replace(/<[^>]+>/g, " ").replace(/\bstopped at step s[0-9]\b/g, "")), `${name}: no step id outside the technical record`);
  }
  const record = recordPart(journey.html);
  for (const text of ["empty-weight phone-dark", "^90$", "known", "Enter 90 to 700", "launch"]) assert.ok(record.includes(text), `the technical record holds: ${text}`);
}

function verifyFallbacks({ journey }) {
  const html = journey.html;
  assert.ok(html.includes("Journey 2: proposed-funnel"), "the funnel title falls back to its name");
  assert.ok(html.includes("<div style='font-weight:600'>arrive</div>"), "the step label falls back to the stage id");
  assert.ok(html.includes("50% left") && html.includes("4 form starts and 2 submits."), "a drop-off fraction shows as a whole percent with its reason");
  assert.ok(html.includes("Cannot say how many left.") && html.includes("One number counts visits and the other counts form starts."), "a missing number says why in plain words");
}

function verifyBoard({ board, historical }) {
  const out = line(board);
  assert.strictEqual(out.out, path.join(historical, "board.html"), "findings write board.html");
  assert.strictEqual(out.findings, 2);
  const html = board.html;
  for (const text of ["The top 2 problems", "No eligible codes.", "Types a weight", "F1", "F2", "Every problem found", "measured: ledger: empty-weight", "Weight-conscious adult"]) assert.ok(html.includes(text), `board holds: ${text}`);
  assert.ok(html.indexOf("No eligible codes.") < html.indexOf("The customer, from your brand files"), "the top five come before the customer");
  assert.ok(cards(html).some((c) => c.includes("F1: The weight field clamps")), "a step card lists the findings for its step");
  assert.ok(html.includes("&lt;b&gt;twice&lt;/b&gt;") && !html.includes("<b>twice</b>"), "a plain customer file is shown escaped as one block");
}

function verifyStepCard({ journey }) {
  const card = cards(journey.html).find((c) => c.includes("64 <small>visits</small>"));
  assert.ok(card, "a step card holds the visitor count with a plain unit");
  assert.ok(card.includes("On a phone: 5 taps, 7 keystrokes"), "the same card holds the phone effort sentence");
  assert.ok(card.includes("On a desktop: not walked in this run"), "a size that was not walked says so");
  assert.ok(card.includes("2026-01-01 to 2026-01-07") && !card.includes("small sample"), "dates shown, no small-sample note at 64");
  assert.ok(cards(journey.html).some((c) => c.includes("9 <small>times</small>") && c.includes("small sample")), "a count under 30 says small sample");
}

function verifyOneEntry({ oneEntry }) {
  line(oneEntry);
  const html = oneEntry.html;
  assert.ok(section(html, "Journey 1").includes("64 <small>visits</small>"), "the funnel with an entry keeps its numbers");
  const none = section(html, "Journey 2");
  assert.ok(none.includes("no visitor data") && !none.includes("visits"), "a funnel with no entry says no visitor data");
}

function verifyNotWalked({ partial }) {
  line(partial);
  const first = cards(partial.html)[0];
  assert.ok(first.includes("Not walked") && first.includes("This step was not part of this run."), "a step that is not in the ledger says it was not walked");
  assert.ok(!first.includes("On a phone"), "no effort is invented for an unwalked step");
  const empty = cards(section(partial.html, "Journey 2")).find((c) => c.includes("The robot never sends a real request on the live site."));
  assert.ok(empty, "a step with no walks says why");
}

function verifyProposed({ proposed }) {
  line(proposed);
  const block = section(proposed.html, "What you are approving");
  for (const text of ["The same drift in a proposed file", "If you say yes", "It will keep flagging"]) assert.ok(block.includes(text), `a proposed walk shows: ${text}`);
  assert.ok(!plainPart(proposed.html).includes("^000$"), "the pattern stays in the technical record");
}

function verifyFailed({ failed }) {
  line(failed);
  const html = failed.html;
  assert.ok(html.includes("This walk stopped at step s1:") && html.includes("no visible element"), "the walk says where it stopped");
  assert.ok(html.includes("src='missing-element/phone-dark/01-failed.png'"), "the failure screenshot is shown");
  assert.ok(recordPart(html).includes("Stopped at s1:"), "the technical record holds the error");
}

function verifyErrors({ noLedger }) {
  assert.strictEqual(noLedger.code, 2, "a folder with no ledger exits 2");
  assert.ok(noLedger.stderr.includes("ledger.json"), `message names the file: ${noLedger.stderr.trim()}`);
  assert.strictEqual(noLedger.stdout.trim(), "", "nothing on stdout");
}

function verifyFindingFields({ rejected }) {
  const expected = { noBody: [1, "body"], noMethod: [0, "method"], badBody: [1, "body", "arms"] };
  for (const [name, [index, field, value = field]] of Object.entries(expected)) {
    const run = rejected[name];
    assert.strictEqual(run.code, 2, `${name} exits 2`);
    assert.ok(run.stderr.includes(`index ${index}`) && run.stderr.includes(field) && run.stderr.includes(value), `${name} names the index and the field: ${run.stderr.trim()}`);
    assert.strictEqual(run.stdout.trim(), "", `${name} writes nothing on stdout`);
  }
}

const rowOf = (html, code) => html.split("<tr>").find((r) => r.includes(`<td>${code}</td>`)) || assert.fail(`no row for ${code}`);

function verifyBoardBody({ board }) {
  for (const name of ["The top 2 problems", "Every problem found"]) {
    const part = section(board.html, name);
    const f1 = rowOf(part, "F1");
    const f2 = rowOf(part, "F2");
    assert.ok(f1.includes("<td>brain</td>"), `${name}: F1 shows its body`);
    assert.ok(f2.includes("<td>hands</td>"), `${name}: F2 shows its body`);
    assert.ok(f1.indexOf("<td>brain</td>") < f1.indexOf("<td>designer-skills/error-handling-ux/"), `${name}: F1 method follows its body`);
    assert.ok(f2.indexOf("<td>hands</td>") < f2.indexOf("<td>designer-skills/visual-hierarchy/"), `${name}: F2 method follows its body`);
  }
}

const STORY_NAMES = ["goal", "action", "place", "thought", "mood", "pain", "chance"];

function verifyStageStory({ journey }) {
  const funnel = JSON.parse(fs.readFileSync(H.funnel("fixture"), "utf8"));
  assert.deepStrictEqual(loadInput(H.funnel("fixture")).problems, [], "the funnel schema accepts the seven fields");
  const all = cards(journey.html);
  const told = all.find((c) => c.includes("64 <small>visits</small>"));
  const silent = all.find((c) => c.includes("Types a weight"));
  for (const name of STORY_NAMES) {
    const title = STAGE_PROPERTIES[name] && STAGE_PROPERTIES[name].title;
    assert.ok(title, `the funnel schema gives ${name} a plain label`);
    assert.ok(told.includes(`<div class='k'>${title}</div><div>${funnel.stages[0][name]}</div>`), `the step card shows ${name} under its label`);
    assert.ok(all.filter((c) => c !== told).every((c) => !c.includes(title)), `no other step card shows the label of ${name}`);
  }
  assert.ok(silent && !silent.includes(funnel.stages[0].goal), "a stage with none of the fields shows none");
}

const loadedNamed = (loaded, name) => loaded.experiences.find((l) => l.experience.name === name);

function verifyBareApproved({ guard, guardOut, guardRun }) {
  const loaded = loadInput(guard);
  const problem = loaded.problems.find((p) => p.includes("bare-approved.json"));
  assert.ok(problem && problem.includes('spinbutton "Weight"'), `the message names the file and the field: ${loaded.problems.join(" | ")}`);
  assert.strictEqual(loadedNamed(loaded, "bare-approved"), undefined, "the file does not load");
  assert.strictEqual(guardRun.code, 2, `experience.js exits 2, stderr: ${guardRun.stderr.trim()}`);
  assert.ok(guardRun.stderr.includes("bare-approved.json") && guardRun.stderr.includes('spinbutton "Weight"'), "stderr names the file and the field");
  assert.ok(!guardRun.stderr.includes("texty-approved.json"), "the file that types text is not named");
  assert.ok(!fs.existsSync(guardOut), "no run folder, so Chrome never opened");
}

function verifyStageCoverage({ guard }) {
  const loaded = loadInput(guard);
  const paired = loadedNamed(loaded, "paired-typer");
  assert.ok(paired && paired.experience.flags === undefined, "a cases step in the same stage covers the field");
  assert.ok(loaded.problems.some((p) => p.includes("elsewhere-typer.json") && p.includes('"elsewhere"')), "a cases step in another stage does not, and the message names the stage");
  assert.strictEqual(loaded.problems.length, 2, `only the two bare approved files fail: ${loaded.problems.join(" | ")}`);
}

function verifyProposedFlag({ guard }) {
  const loaded = loadInput(guard);
  assert.deepStrictEqual(loadedNamed(loaded, "bare-proposed").experience.flags, ["no-cases"], "a proposed file loads and carries no-cases");
  const others = loaded.experiences.filter((l) => !["bare-proposed", "texty-approved"].includes(l.experience.name));
  assert.ok(others.every((l) => l.experience.flags === undefined), "no other file carries a flag");
}

function verifyTextValue({ guard }) {
  const loaded = loadInput(guard);
  const typed = loadedNamed(loaded, "texty-approved");
  assert.ok(typed, `an approved file that types abc into a textbox with no cases loads: ${loaded.problems.join(" | ")}`);
  assert.deepStrictEqual(typed.experience.flags, ["no-cases"], "it carries no-cases");
}

function verifyNoStageNoGuard({ guard }) {
  const loaded = loadInput(path.join(guard, "..", "..", "experiences"));
  assert.deepStrictEqual(loaded.problems, [], "a folder has no stage, so the guard waits for a funnel");
  assert.strictEqual(loaded.experiences.length, 7, "all seven files load");
}

function verifyPathCost({ journey }) {
  const enter = cards(journey.html).find((c) => c.includes("Types a weight"));
  assert.ok(enter.includes("On a phone: 1 tap, 4 keystrokes, no scrolling"), "a step card counts the visitor's own steps, not the five cases");
  assert.ok(journey.html.includes("On a phone. 5 taps, 29 keystrokes, no scrolling."), "the cases walk keeps its own cost under its own heading");
}

function verifyFirstTapVerdict() {
  const idle = { changed: [] };
  const moved = { changed: ["scroll_y"] };
  assert.strictEqual(verdictOf([idle, moved, moved]), VERDICTS.dead, "a first tap that changes nothing is dead for the visitor");
  assert.strictEqual(verdictOf([moved, idle, moved]), VERDICTS.deadAfterFirst, "a later idle tap is dead-after-first");
  assert.strictEqual(verdictOf([moved, moved, moved]), VERDICTS.ok, "three taps that all change something are ok");
}

function verifyNoEffectSentence() {
  const steps = [{ flags: ["no-effect"], on: { role: "link", name: "Find out how much" } }];
  const lines = flagSentences(steps, { height: 844 });
  assert.ok(lines.some((l) => l.includes("nothing happens")), "the journey page says a dead tap does nothing");
}

// The journey page shows every window of every walk, landing first, each with its screenshot.
function verifyWindowSection({ journey }) {
  const html = journey.html;
  assert.ok(html.includes("<h2>Window by window</h2>"), "the window section is on the journey page");
  const section = html.slice(html.indexOf("<h2>Window by window</h2>"));
  assert.ok(/<td><b>landing<\/b><\/td>/.test(section), "the first row is the landing window");
  assert.ok(/<img src='[^']*window-01\.png'/.test(section), "a window shows its own screenshot");
  assert.ok(section.includes("No rival walked"), "a step with no rival says so");
}

const approvalRowOf = (html, goal) => section(html, "Saved walks").split("<tr>").find((r) => r.includes(goal)) || assert.fail(`no saved walk for: ${goal}`);
const goalOf = (name) => JSON.parse(fs.readFileSync(H.experience(name), "utf8")).goal;

// A walk that stopped on an error has no expectation to flag, and "Nothing" would say the page works.
function verifyApprovalOfFailedWalk({ failed }) {
  line(failed);
  const row = approvalRowOf(failed.html, goalOf("missing-element"));
  assert.ok(row.includes("visible"), `the row lists the error: ${row}`);
  assert.ok(!row.includes("Nothing"), `the row does not say the walk works: ${row}`);
}

function verifyApprovalOfOtherTheme({ variant }) {
  line(variant);
  const row = approvalRowOf(variant.html, goalOf("own-weight"));
  assert.ok(row.includes(LIGHT_DRIFT), `a failure in the light walk shows in the row: ${row}`);
}

const os = require("os");

function runMapPageSync(args) {
  const run = spawnSync(process.execPath, [path.join(__dirname, "..", "map-page.js"), ...args], { encoding: "utf8" });
  assert.ifError(run.error);
  assert.strictEqual(run.status, 0, `map-page.js failed: ${run.stderr || run.stdout}`);
  const out = JSON.parse(run.stdout.trim()).out;
  return { out, html: fs.readFileSync(out, "utf8") };
}

function makeCoverageFixture(tmp) {
  const runDir = path.join(tmp, "run");
  const funnelsDir = path.join(tmp, "funnels");
  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(funnelsDir, { recursive: true });

  const funnel = {
    schema_version: 1,
    name: "app-core",
    title: "Core signed-in flows",
    goal: "Complete signed-in tasks",
    surface: "app",
    main: true,
    stages: [
      { id: "create-post", label: "Create post", paths: ["/content/social"], experiences: ["create-post-populated"] },
      { id: "brand-kit", label: "Brand kit", paths: ["/brand"], experiences: ["brand-kit-populated"] },
      { id: "agents", label: "Agents", paths: ["/agents"], experiences: ["agents-populated"] },
    ],
  };
  fs.writeFileSync(path.join(funnelsDir, "app-core.json"), JSON.stringify(funnel));

  const baseEntry = (name, size, extra) => ({
    name,
    status: "approved",
    goal: `Walk ${name}`,
    size,
    theme: "dark",
    viewport: size === "phone" ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    totals: { clicks: 0, keys: 0, scroll_px: 0, scroll_screens: 0 },
    expectations: [],
    windows: [],
    steps: [],
    ...extra,
  });

  const ledger = {
    run_id: "20261227-022300-abcd",
    started: "2026-12-27T02:23:00Z",
    base: "http://127.0.0.1:3000",
    driver: { tool: "playwright", version: "1.63.0", from: "plugin", launches: 1 },
    experiences: [
      // Same task_complete populated walk on phone + desktop must count ONCE.
      baseEntry("create-post-populated", "phone", {
        coverage_type: "task_complete",
        trace: { state: "populated", story_ids: ["US-1"], use_case_ids: ["UC-1"], tr_ids: ["TR-1"], operation_ids: ["POST /posts"] },
        steps: [{ do: "setup" }, { do: "click", clicks: 1, keys: 0, scroll_px: 0 }, { do: "type", clicks: 0, keys: 5, scroll_px: 0 }],
        page: { tti_ms: 1200, slow_tti: false },
      }),
      baseEntry("create-post-populated", "desktop", {
        coverage_type: "task_complete",
        trace: { state: "populated", story_ids: ["US-1"], use_case_ids: ["UC-1"], tr_ids: ["TR-1"], operation_ids: ["POST /posts"] },
        steps: [{ do: "click", clicks: 1, keys: 0, scroll_px: 0 }, { do: "type", clicks: 0, keys: 5, scroll_px: 0 }],
        page: { tti_ms: 900, slow_tti: false },
      }),
      // Passive populated render_only walk with slow TTI across phone + desktop counts ONCE.
      baseEntry("brand-kit-populated", "phone", {
        coverage_type: "render_only",
        trace: { state: "populated", use_case_ids: ["UC-2"] },
        steps: [{ do: "setup" }, { do: "expect", clicks: 0, keys: 0, scroll_px: 0 }],
        page: { tti_ms: 4200, slow_tti: true },
      }),
      baseEntry("brand-kit-populated", "desktop", {
        coverage_type: "render_only",
        trace: { state: "populated", use_case_ids: ["UC-2"] },
        steps: [{ do: "expect", clicks: 0, keys: 0, scroll_px: 0 }],
        page: { tti_ms: 3800, slow_tti: true },
      }),
      // Blocked walk with an interactive step across phone + desktop counts ONCE.
      baseEntry("agents-populated", "phone", {
        coverage_type: "blocked_by_product_defect",
        trace: { state: "populated", use_case_ids: ["UC-3"] },
        steps: [{ do: "click", clicks: 1, keys: 0, scroll_px: 0 }],
        page: { tti_ms: 1500 },
      }),
      baseEntry("agents-populated", "desktop", {
        coverage_type: "blocked_by_product_defect",
        trace: { state: "populated", use_case_ids: ["UC-3"] },
        steps: [{ do: "click", clicks: 1, keys: 0, scroll_px: 0 }],
        page: { tti_ms: 1400 },
      }),
      // Explicit -loading walk with tti_ms > 3000 is exempt from slowRoutes.
      baseEntry("agents-loading", "phone", {
        coverage_type: "render_only",
        trace: { state: "loading" },
        steps: [{ do: "expect", clicks: 0, keys: 0, scroll_px: 0 }],
        page: { tti_ms: 5100 },
      }),
    ],
  };
  fs.writeFileSync(path.join(runDir, "ledger.json"), JSON.stringify(ledger));

  const findings = [
    {
      code: "F1",
      bucket: "critical issue",
      funnel: "app-core",
      stage: "agents",
      body: "hands",
      method: "product-ux/task-complete: primary create entry works",
      severity: 4,
      problem: "No button exists to create an agent on /agents",
      fix: "Add a Create agent button on /agents",
      evidence: [{ kind: "measured", what: "live-agents.png" }],
      story_ids: ["US-3"],
      use_case_ids: ["UC-3"],
      tr_ids: ["TR-3"],
      operation_id: "POST /agents",
      defect_tag: "missing_ui_entry",
      source: "live",
    },
    {
      code: "F2",
      bucket: "ux problem",
      funnel: "app-core",
      stage: "brand-kit",
      body: "brain",
      method: "product-ux/tti: route settles within 3s",
      severity: 3,
      problem: "Brand kit takes 4.2s before content renders",
      fix: "Prefetch brand tokens on workspace boot",
      evidence: [{ kind: "measured", what: "ledger: brand-kit-populated" }],
      use_case_ids: ["UC-2"],
    },
    {
      code: "F3",
      bucket: "recommendation",
      funnel: "app-core",
      stage: "create-post",
      body: "eyes",
      method: "visual-hierarchy: tighten caption spacing",
      severity: 2,
      problem: "Secondary caption sits 4px wider than its label",
      fix: "Align caption padding to 12px",
      evidence: [{ kind: "measured", what: "ledger: create-post-populated" }],
    },
  ];
  const findingsFile = path.join(runDir, "findings.json");
  fs.writeFileSync(findingsFile, JSON.stringify(findings));

  const writePack = (name, useCases) => {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, JSON.stringify({
      features: [{ id: "feat-1", use_case_ids: useCases, story_ids: ["US-1"] }],
      test_bindings: [{ test_row_id: "TR-1" }],
    }));
    return file;
  };
  const pack1 = writePack("pack-1.json", ["UC-1"]);
  const pack2 = writePack("pack-2.json", ["UC-1", "UC-2"]);
  return { runDir, funnelsDir, findingsFile, pack1, pack2 };
}

function verifyVerificationPackAndDedup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "map-cov-"));
  try {
    const { runDir, funnelsDir, findingsFile, pack1, pack2 } = makeCoverageFixture(tmp);

    // Explicit --verification-pack with 1 use case -> denominator is 1 / 1 (phone + desktop deduplicated).
    const r1 = runMapPageSync([runDir, "--funnels", funnelsDir, "--findings", findingsFile, "--app", "--verification-pack", pack1]);
    assert.ok(r1.html.includes("Task complete: 1 / 1 use cases"), "1-UC pack sets denominator to 1 / 1");
    assert.ok(r1.html.includes("Render only: 2"), "render_only counts unique walks (brand-kit-populated + agents-loading), not viewports");
    assert.ok(r1.html.includes("Blocked by product defect: 1"), "blocked walk deduplicated across phone + desktop");
    assert.ok(r1.html.includes("Interactive populated: 2"), "interactive populated counts unique walks (create-post + agents)");
    assert.ok(r1.html.includes("cov-warn'>Passive populated: 1"), "passive populated counts once and is highlighted");
    assert.ok(r1.html.includes("cov-warn'>Slow routes (&gt;3s): 1"), "slow routes counts once and exempts -loading walks");

    // Changing pack from 1 to 2 use cases changes rendered denominator from 1 / 1 to 1 / 2.
    const r2 = runMapPageSync([runDir, "--funnels", funnelsDir, "--findings", findingsFile, "--app", "--verification-pack", pack2]);
    assert.ok(r2.html.includes("Task complete: 1 / 2 use cases"), "2-UC pack changes denominator to 1 / 2");
    assert.ok(!r2.html.includes("Task complete: 1 / 1 use cases"), "old 1 / 1 denominator is replaced");

    // Handoff.json fallback (no --verification-pack flag, relative path resolved from runDir).
    const relPack = path.relative(runDir, pack2);
    fs.writeFileSync(path.join(runDir, "handoff.json"), JSON.stringify({ verification_pack: relPack }));
    const rHandoff = runMapPageSync([runDir, "--funnels", funnelsDir, "--findings", findingsFile, "--app"]);
    assert.ok(rHandoff.html.includes("Task complete: 1 / 2 use cases"), "handoff.json verification_pack sets denominator when flag is omitted");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function verifyRequirementsFailuresSection() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "map-req-"));
  try {
    const { runDir, funnelsDir, findingsFile, pack2 } = makeCoverageFixture(tmp);
    const { html } = runMapPageSync([runDir, "--funnels", funnelsDir, "--findings", findingsFile, "--app", "--verification-pack", pack2]);

    const reqHeading = "<h2>Requirements and task failures</h2>";
    const topHeading = "<h2>The top 3 problems</h2>";
    assert.ok(html.includes(reqHeading), "Requirements and task failures heading is rendered");
    assert.ok(html.includes(topHeading), "The top N problems heading is still rendered");
    assert.ok(html.indexOf(reqHeading) < html.indexOf(topHeading), "Requirements and task failures appears BEFORE The top N problems");

    const reqSection = section(html, "Requirements and task failures");
    for (const h of ["Code", "Step", "Story / Op / UC / TR", "Defect tag", "Source", "Problem", "Exact change", "Proof", "Confidence", "Status"]) {
      assert.ok(reqSection.includes(`<th>${h}</th>`), `requirements table has header: ${h}`);
    }

    const f1 = rowOf(reqSection, "F1");
    assert.ok(f1.includes("missing_ui_entry"), "F1 shows its defect_tag");
    assert.ok(f1.includes("<td>live</td>"), "F1 shows source=live");
    assert.ok(f1.includes("US-3") && f1.includes("UC-3") && f1.includes("TR-3") && f1.includes("POST /agents"), "F1 shows full trace");

    const f2 = rowOf(reqSection, "F2");
    assert.ok(f2.includes("<td>loopback</td>"), "F2 defaults source to loopback");
    assert.ok(f2.includes("UC-2"), "severity>=3 traced finding appears in requirements failures");

    assert.ok(!reqSection.includes("<td>F3</td>"), "low-severity untagged polish finding stays out of requirements failures");
    assert.ok(section(html, "The top 3 problems").includes("<td>F3</td>"), "polish finding remains in top problems table");

    // Empty requirements failures on an --app board renders clean empty line.
    const polishOnly = path.join(runDir, "polish-findings.json");
    fs.writeFileSync(polishOnly, JSON.stringify([JSON.parse(fs.readFileSync(findingsFile, "utf8"))[2]]));
    const emptyApp = runMapPageSync([runDir, "--funnels", funnelsDir, "--findings", polishOnly, "--app", "--verification-pack", pack2]);
    assert.ok(emptyApp.html.includes("No requirements or task failures recorded in this run."), "--app board with 0 requirements failures shows clean empty line");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function verifyDecisions() {
  const run = spawnSync(process.execPath, ["--test", path.join(__dirname, "decisions.test.js")], { encoding: "utf8" });
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

const extra = [
  ["--verification-pack and handoff.json set totalUseCases authoritatively and deduplicate walks across viewports", verifyVerificationPackAndDedup],
  ["board renders Requirements and task failures ahead of The top problems with defect_tag and live/loopback source", verifyRequirementsFailuresSection],
  ["the board and handoff share decision coverage and selection rules", verifyDecisions],
  ["the journey page shows each window with its screenshot, landing first", verifyWindowSection],
  ["a first tap that changes nothing makes the control dead, whatever a later tap does", verifyFirstTapVerdict],
  ["the journey page has a sentence for a tap that changes nothing", verifyNoEffectSentence],
  ["the approval table lists the error of a walk that stopped, and never says nothing is wrong", verifyApprovalOfFailedWalk],
  ["the approval table lists a failed expectation from any walk of the same experience", verifyApprovalOfOtherTheme],
  ["a findings file where a finding lacks body or method, or holds an unknown body, exits 2 with the index and the field", verifyFindingFields],
  ["the funnel board shows the body and the method on each finding row", verifyBoardBody],
  ["an approved file that types a number into a field with no cases step in its stage fails to load and exits 2", verifyBareApproved],
  ["cases cover a typed field only inside their own stage", verifyStageCoverage],
  ["a proposed file with an uncovered typed field loads and carries no-cases", verifyProposedFlag],
  ["an approved file that types text, not a number, loads and carries no-cases", verifyTextValue],
  ["files given without a funnel have no stage, so the guard does not apply", verifyNoStageNoGuard],
  ["a step card counts the visitor's own steps and leaves out the walks of a cases step", verifyPathCost],
  ["a step card shows each story field the stage holds, with a plain label, and nothing for a stage without them", verifyStageStory],
];

if (require.main === module) {
  const standalone = [
    ["--verification-pack and handoff.json set totalUseCases authoritatively and deduplicate walks across viewports", verifyVerificationPackAndDedup],
    ["board renders Requirements and task failures ahead of The top problems with defect_tag and live/loopback source", verifyRequirementsFailuresSection],
    ["a first tap that changes nothing makes the control dead, whatever a later tap does", verifyFirstTapVerdict],
    ["the journey page has a sentence for a tap that changes nothing", verifyNoEffectSentence],
  ];
  let failed = 0;
  for (const [name, fn] of standalone) {
    try {
      fn();
      console.log(`PASS ${name}`);
    } catch (e) {
      failed += 1;
      console.error(`FAIL ${name}: ${e.message}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}

module.exports = { extra, buildPages, verifyJourney, verifyWords, verifyFallbacks, verifyBoard, verifyStepCard, verifyOneEntry, verifyNotWalked, verifyProposed, verifyFailed, verifyErrors };
