const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const scripts = path.resolve(__dirname, "..");
const fixture = path.join(__dirname, "fixture");
const findings = require("./fixture/findings.json").slice(0, 1);
const state = { name: "connections", size: "phone", theme: "dark", visit_id: "arrival" };
const longText = "Connect ".repeat(520) + "account";
const items = [
  { id: "heading", kind: "text", name: "", text: longText },
  { id: "plug", kind: "icon", name: "Plug", text: "" },
  { id: "card-a", kind: "panel", name: "CRM card", text: "" },
  { id: "card-b", kind: "panel", name: "CRM card", text: "" },
];

function bindProof(proposal) {
  const { action, state, targets, change, destination } = proposal;
  proposal.evidence.scope = structuredClone({ action, state, targets, change, ...(destination ? { destination } : {}) });
}

function makeRun() {
  const dir = fs.mkdtempSync(path.resolve(process.env.DECISIONS_TMP || "/tmp", "decisions-"));
  const file = (name) => path.join(dir, name + ".json");
  const write = (name, data) => fs.writeFileSync(file(name), JSON.stringify(data));
  const cli = (name, ...args) => {
    const run = spawnSync(process.execPath, [path.join(scripts, name + ".js"), ...args], { encoding: "utf8" });
    assert.ifError(run.error);
    return run;
  };
  const review_id = "9e83a7ee-5855-4470-8df2-449e7383b573";
  const window = { visit_id: state.visit_id, n: 1, text: longText.slice(0, 4000), shot: "view.png",
    inventory: { items, incomplete: [] }, cost: { clicks: 0, keys: 0, scroll_px: 0 } };
  const ledger = { review_id, started: "2026-12-22", experiences: [{
    name: state.name, size: state.size, theme: state.theme, windows: [window], expectations: [], steps: [],
  }] };
  const keep = (id) => ({ action: "keep", state, targets: [{ id }], reason: "The customer uses this cue." });
  const proposal = {
    action: "emphasize", state, targets: [{ id: "heading" }], reason: "Make the next step easier to spot.",
    change: findings[0].fix, confidence: 91, code: "F1", evidence: {
      file: "observation.txt", observation: "Compare the weight error before and after emphasis.",
      checks: { safeguards: "Tab order and keyboard entry worked.", attention: "The intended action stayed dominant under blur." },
    },
  };
  bindProof(proposal);
  const decisions = { review_id, decisions: [proposal, keep("plug"), keep("card-a"), keep("card-b")] };
  const handoff = { schema_version: 1, brand: "fixture", brand_pack: path.join(fixture, "customer.json"),
    funnel: "fixture", funnel_file: path.join(fixture, "verify-fixture/funnels/fixture.json"), stage: "enter",
    run_dir: dir, stage_data: "stage-data.json", ledgers: ["ledger.json"], windows: "windows.json",
    findings: "findings.json", picked: ["F1"] };
  write("ledger", ledger);
  write("findings", findings);
  write("decisions", decisions);
  write("handoff", handoff);
  write("windows", []);
  fs.writeFileSync(path.join(dir, "observation.txt"), "Keyboard and blur check. See the proposed weight error.");
  fs.copyFileSync(path.join(fixture, "stage-data.json"), file("stage-data"));
  return { dir, file, write, cli, ledger, window, proposal, decisions, handoff,
    rank: () => cli("check-findings", "--before-ranking", dir),
    check: () => cli("check-findings", file("findings")),
    select: () => cli("check-handoff", file("handoff")),
    board: () => cli("map-page", dir, "--funnels", path.join(fixture, "verify-fixture/funnels"), "--findings", file("findings")) };
}

function exits(run, code, match) {
  assert.equal(run.status, code, run.stderr + run.stdout);
  if (match) assert.match(run.stderr + run.stdout, match);
}

for (const [name, mutate, expected] of [
  ["word beyond the summary", (r) => { r.proposal.targets[0].words = [0, 520]; r.write("decisions", r.decisions); }, /heading.*word/],
  ["offscreen icon", (r) => { r.decisions.decisions.splice(1, 1); r.write("decisions", r.decisions); }, /plug/],
  ["repeated card", (r) => { r.decisions.decisions.pop(); r.write("decisions", r.decisions); }, /card-b/],
  ["duplicate decision", (r) => { r.decisions.decisions.push(r.decisions.decisions[2]); r.write("decisions", r.decisions); }, /card-a.*overlap/],
  ["uninspected window", (r) => { r.ledger.experiences[0].windows.push({ visit_id: "return" }); r.write("ledger", r.ledger); }, /return.*inventory/],
  ["incomplete inventory", (r) => { r.window.inventory.incomplete.push("embedded text"); r.write("ledger", r.ledger); }, /embedded text/],
  ["stale run", (r) => { r.decisions.review_id = "9612c14c-2537-4d10-882c-653a65550209"; r.write("decisions", r.decisions); }, /review_id/],
  ["missing decisions", (r) => r.write("decisions", null), /decisions/],
]) {
  test(name + " blocks ranking, board and handoff", () => {
    const run = makeRun();
    mutate(run);
    for (const gate of [run.check, run.board, run.select, run.rank]) exits(gate(), 2, expected);
  });
}

test("ranking accepts full phrase coverage before finding codes exist", () => {
  const r = makeRun();
  delete r.proposal.code;
  r.proposal.targets[0].words = [0, 520];
  bindProof(r.proposal);
  r.decisions.decisions.push({ action: "keep", state, targets: [{ id: "heading", words: [520, 521] }], reason: "Keep the noun." });
  r.write("decisions", r.decisions);
  exits(r.rank(), 0);
});

test("historical board stays readable and historical picks cannot authorize changes", () => {
  const r = makeRun();
  r.write("ledger", { ...r.ledger, review_id: undefined, experiences: [] });
  const historical = path.join(r.dir, "historical");
  fs.mkdirSync(historical);
  for (const name of ["ledger", "windows", "findings", "stage-data", "handoff"]) {
    fs.copyFileSync(r.file(name), path.join(historical, name + ".json"));
  }
  const handoff = path.join(historical, "handoff.json");
  exits(r.cli("map-page", historical, "--funnels", path.join(fixture, "verify-fixture/funnels"),
    "--findings", path.join(historical, "findings.json")), 0);
  fs.writeFileSync(handoff, JSON.stringify({ ...r.handoff, run_dir: historical }));
  exits(r.cli("check-handoff", handoff), 2, /Historical/);
  fs.writeFileSync(handoff, JSON.stringify({ ...r.handoff, run_dir: historical, picked: [] }));
  exits(r.cli("check-handoff", handoff), 0);
});

for (const [name, mutate, detail] of [
  ["missing proof", (r) => { delete r.proposal.evidence; }, /evidence/],
  ["unknown target", (r) => { r.proposal.targets[0].id = "unknown"; }, /unknown/],
  ["changed fix", (r) => r.write("findings", [{ ...findings[0], fix: "A different proposal" }]), /exact change/],
  ["unsupported relocation", (r) => { r.proposal.action = "relocate"; }, /destination/],
  ["invalid confidence", (r) => { r.proposal.confidence = 101; }, /confidence/],
]) {
  test(name + " cannot qualify at handoff", () => {
    const r = makeRun();
    mutate(r);
    r.write("decisions", r.decisions);
    exits(r.select(), 2, detail);
  });
}

for (const [action, checks, removed] of [
  ["delete", { loss: "The header count disappears.", retained: "The filters still show the count." }, "loss"],
  ["consolidate", { equivalence: "Both setup cards point to the same CRM setup.", retained: "The outage message keeps the retry." }, "retained"],
  ["show conditionally", { condition: "Hide the filter only while its records equal the unfiltered set.", retained: "Restore it when the sets diverge." }, "condition"],
  ["add", { attention: "The plug icon leaves Connect as the dominant control.", effort: "The familiar icon identifies Connections on arrival." }, "effort"],
]) {
  test(action + " requires its own evidence checks", () => {
    const r = makeRun();
    r.proposal.action = action;
    if (action === "add") {
      r.decisions.decisions.push({ action: "keep", state, targets: r.proposal.targets, reason: "Keep the heading." });
      r.proposal.targets = [];
    }
    Object.assign(r.proposal.evidence.checks, checks);
    bindProof(r.proposal);
    r.write("decisions", r.decisions);
    exits(r.rank(), 0);
    exits(r.select(), 0);
    delete r.proposal.evidence.checks[removed];
    r.write("decisions", r.decisions);
    const missing = new RegExp(removed);
    exits(r.rank(), 2, missing);
    exits(r.select(), 2, missing);
  });
}

test("a reviewed relocation names a distinct inventoried destination", () => {
  const r = makeRun();
  const destination = { ...state, visit_id: "settings" };
  r.ledger.experiences[0].windows.push({ ...r.window, visit_id: "settings", n: 2,
    inventory: { items: [{ id: "settings-heading", kind: "text", text: "Settings", name: "" }], incomplete: [] } });
  r.proposal.action = "relocate";
  r.proposal.destination = destination;
  Object.assign(r.proposal.evidence.checks, {
    destination: "Settings is where members configure providers.",
    destination_inventory: "Settings has an account link and no connection control.",
    placement: "Members already open Settings to configure this provider.",
    retained: "Keyboard users can reach the new location through Settings.",
  });
  r.decisions.decisions.push({ action: "keep", state: destination, targets: [{ id: "settings-heading" }], reason: "Name the page." });
  r.write("ledger", r.ledger);
  bindProof(r.proposal);
  r.write("decisions", r.decisions);
  exits(r.rank(), 0);
  exits(r.select(), 0);
  r.proposal.destination = state;
  r.write("decisions", r.decisions);
  exits(r.select(), 2, /different inspected visit/);
});

test("coverage cannot substitute for proof of a different known target", () => {
  const r = makeRun();
  r.proposal.targets[0].id = "plug";
  r.decisions.decisions[1].targets[0].id = "heading";
  r.write("decisions", r.decisions);
  exits(r.check(), 0);
  exits(r.board(), 0);
  exits(r.rank(), 2, /evidence scope/);
  exits(r.select(), 2, /evidence scope/);
});

test("handoff selection respects the original percentage", () => {
  const r = makeRun();
  for (const confidence of [90, 90.01, 91]) {
    r.proposal.confidence = confidence;
    r.proposal.eligible = confidence === 90;
    r.write("decisions", r.decisions);
    exits(r.check(), 0);
    exits(r.board(), 0);
    exits(r.select(), confidence === 90 ? 2 : 0);
  }
});

for (const driver of ["playwright", "puppeteer"]) {
  test(`board and handoff agree at 90 and 91 percent [${driver}]`, async () => {
    const { withBrowser } = require("../lib/browser");
    const { pathToFileURL } = require("node:url");
    const launcher = driver === "playwright" ? require("playwright-core").chromium : require("puppeteer-core");
    const adapter = { launch({ executablePath, args }) {
      const local = process.env.DECISIONS_SINGLE_PROCESS ? ["--single-process", "--no-zygote"] : [];
      return launcher.launch({ executablePath, headless: true, args: [...args, ...local],
        ...(driver === "puppeteer" ? { pipe: true } : {}) });
    } };
    await withBrowser(adapter, async (browser) => {
      const page = await browser.newPage();
      const selected = "input[aria-label='Select F1']";
      for (const confidence of [90, 91]) {
        const r = makeRun();
        r.proposal.confidence = confidence;
        r.proposal.eligible = true;
        r.write("decisions", r.decisions);
        exits(r.check(), 0);
        exits(r.board(), 0);
        exits(r.select(), confidence === 90 ? 2 : 0, confidence === 90 ? /Pending review/ : undefined);
        await page.goto(pathToFileURL(path.join(r.dir, "board.html")).href);
        const status = confidence === 90 ? "Pending review" : "Eligible";
        for (const width of [375, 1280]) {
          const viewport = { width, height: 900 };
          if (driver === "playwright") await page.setViewportSize(viewport);
          else await page.setViewport(viewport);
          const observed = await page.evaluate(({ status, selected }) => ({
            statuses: [...document.querySelectorAll("td")].filter((cell) =>
              cell.textContent === status && cell.getBoundingClientRect().height > 0).length,
            links: [...document.links].filter((link) => link.textContent === "Decision evidence").length,
            choices: document.querySelectorAll(selected).length,
          }), { status, selected });
          assert.deepEqual(observed, { statuses: 2, links: 2, choices: confidence === 91 ? 1 : 0 });
        }
        if (confidence === 91) {
          await page.click(selected);
          assert.ok(await page.evaluate((selector) => document.querySelector(selector).checked, selected));
        }
        if (process.env.DECISIONS_SCREENSHOT_DIR) {
          const table = await page.$("table");
          await table.screenshot({ path: path.join(process.env.DECISIONS_SCREENSHOT_DIR, `board-${driver}-${confidence}.png`) });
        }
      }
      const pending = makeRun();
      delete pending.proposal.evidence;
      pending.write("decisions", pending.decisions);
      exits(pending.board(), 0);
      await page.goto(pathToFileURL(path.join(pending.dir, "board.html")).href);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("td span")]
        .filter((cell) => cell.textContent === "Pending review").length), 2);
      assert.equal(await page.$(selected), null);
      exits(pending.select(), 2, /missing local decision evidence/);
    });
  });
}

test("visual inspection closes only the reviewed image and accounts for its words", t => {
  const r=makeRun();
  t.after(()=>fs.rmSync(r.dir,{recursive:true,force:true}));
  r.window.inventory.items = [...items,{id:"logo",kind:"img",text:"",name:"Meta",inspect:true}];
  r.write("ledger",r.ledger);
  const decision={state,action:"keep",reason:"Identify the connector",targets:[{id:"logo"}]};
  r.decisions.decisions.push(decision);
  r.write("decisions",r.decisions);
  assert.equal(r.rank().status,2);
  r.decisions.inspections=[{id:"logo",state,file:"observation.txt",observation:"Two printed words",text:"Meta Instagram"}];
  decision.targets[0].words=[0,1];
  r.write("decisions",r.decisions);
  assert.equal(r.rank().status,2);
  decision.targets[0].words=[0,2];
  r.write("decisions",r.decisions);
  assert.equal(r.rank().status,0);
});

test("move the plug beside Connections only with an inspected heading", t=>{
  const r=makeRun();
  t.after(()=>fs.rmSync(r.dir,{recursive:true,force:true}));
  const keep=r.decisions.decisions.find(d=>d.targets[0].id==="plug");
  keep.targets=[{id:"heading"}];
  const proposal=r.proposal;
  const change="Move the plug beside Connections";
  r.write("findings",[{...findings[0],fix:change}]);
  Object.assign(proposal,{action:"relocate",targets:[{id:"plug"}],change});
  Object.assign(proposal.evidence.checks,{
    destination:"Names the page",destination_inventory:"One heading, no other icons",
    placement:"The plug identifies Connections",retained:"Keep heading text and accessible name"
  });
  for(const [id,status] of [["heading",0],["plug",2],["unknown",2]]) {
    proposal.destination={...state,id};
    bindProof(proposal);
    r.write("decisions",r.decisions);
    exits(r.select(),status);
  }
});
