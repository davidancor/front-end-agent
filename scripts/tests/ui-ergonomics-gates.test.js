// Run with node --test scripts/tests/ui-ergonomics-gates.test.js.
// Verifies the 4 fail-closed UI ergonomics and cognitive-clarity invariants across
// experience.js (--app / --strict) and check-handoff.js (--app):
//   1. dead_controls === 0 (sweep dead controls and inert DOM anchors/buttons)
//   2. WCAG dark-mode contrast + 8px blur squint primary-CTA dominance (including CSS gradient primary buttons)
//   3. 44x44px minimum phone tap targets + 8px target spacing
//   4. Cognitive-clutter and zero-leaked-engineering-tokens (API.NNN, UCNN, FR-NNNN, repo paths)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { ergonomicsProblemsForEntry, findLeakedEngineeringTokens, summarize } = require("../lib/ledger");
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

const COMPLIANT_DARK_HTML = `<!doctype html>
<html lang="en" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workspace</title>
<style>
  body { margin: 0; padding: 24px; background: #000000; color: #e6edf3; font: 16px/1.5 system-ui, sans-serif; }
  .actions { display: flex; gap: 12px; margin-top: 20px; align-items: center; }
  .bg-button-primary {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 160px; min-height: 44px; padding: 0 18px; border: 0; border-radius: 10px;
    background-image: linear-gradient(180deg, #8AB6D6 0%, #8AB6D6 100%);
    background-color: transparent; color: #061915; font: 600 15px/1 system-ui, sans-serif;
  }
  .secondary {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 96px; min-height: 44px; padding: 0 14px; border: 1px solid rgba(251,252,252,0.22);
    border-radius: 10px; background: #11161E; color: #e6edf3; text-decoration: none;
  }
</style>
</head>
<body>
  <main>
    <h1>Campaign overview</h1>
    <p id="summary">14 verified conversions in the last 30 days.</p>
    <div class="actions">
      <button type="button" class="bg-button-primary" data-primary-cta onclick="document.getElementById('summary').textContent='Launched'">Launch campaign</button>
      <a class="secondary" href="/details">View report</a>
    </div>
  </main>
</body>
</html>`;

test("pure token and ergonomics ledger gates catch dead_controls, dark low contrast, squint non-dominance, <44x44px or <8px taps, and leaked tokens", () => {
  const plantedPath = ["", "Users", "builder", "workspace", "services", "tenant-api", "src", "index.ts"].join("/");
  const hits = findLeakedEngineeringTokens(`Failed on API.059 and UC104 at ${plantedPath}`);
  assert.deepEqual(hits.map((h) => h.token), ["API.059", "UC104", plantedPath]);
  assert.deepEqual(findLeakedEngineeringTokens("Healthy /home/brief route summary", "/home"), []);

  const sweepFail = summarize([], { controls: [{ name: "Broken", verdict: "dead" }] }, { strict: true });
  assert.equal(sweepFail.dead_controls, 1);
  assert.equal(sweepFail.ok, false);

  const badEntry = {
    name: "client-screen",
    status: "approved",
    size: "phone",
    theme: "dark",
    path: "/plan",
    expectations: [],
    budget: { over: [] },
    axe: [],
    page: {
      low_contrast: [{ text: "Muted", contrast: 2.1, font_size: "14px" }],
      blur: { primary_cta: { target: "#go", text: "Save", contrast: 1.9, score: 400, dominant: false } },
      ergonomics: {
        dead_controls: [{ tag: "a", id: "noop", text: "Noop", reason: "inert-href" }],
        undersized_taps: [{ tag: "button", id: "tiny", text: "Tiny", width: 28, height: 24 }],
        crowded_taps: [{ first: "One", second: "Two", gap_px: 4 }],
        leaked_tokens: [{ kind: "spec_token", token: "API.059" }],
        cognitive_clutter: [{ kind: "competing_primary_ctas", scope: "header", count: 3 }],
      },
    },
    windows: [],
  };
  const problems = ergonomicsProblemsForEntry(badEntry);
  assert.equal(problems.length, 7);
  const strictSummary = summarize([badEntry], null, { strict: true });
  assert.equal(strictSummary.ergonomics_violations, 7);
  assert.equal(strictSummary.ok, false);
});

test("browser runner passes compliant dark-mode 375px phone screen with Danube gradient primary CTA and rejects all 4 planted UI/clarity faults", async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "fe-ergonomics-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));

  const plantedPath = ["", "Users", "builder", "workspace", "services", "tenant-api"].join("/");
  const pages = {
    "/ok": COMPLIANT_DARK_HTML,
    "/details": COMPLIANT_DARK_HTML,
    "/dead": COMPLIANT_DARK_HTML.replace('href="/details"', 'href="#"'),
    "/squint": COMPLIANT_DARK_HTML.replace(
      "linear-gradient(180deg, #8AB6D6 0%, #8AB6D6 100%)",
      "linear-gradient(180deg, #0b0f15 0%, #0b0f15 100%)",
    ).replace("color: #061915;", "color: #e6edf3;"),
    "/small-crowded": COMPLIANT_DARK_HTML.replace("gap: 12px;", "gap: 4px;").replace("min-height: 44px; padding: 0 14px;", "height: 28px; padding: 0 8px;"),
    "/leak": COMPLIANT_DARK_HTML.replace("14 verified conversions in the last 30 days.", `Error in API.059 for UC12 at ${plantedPath}`),
  };

  const base = await serve(t, (req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(pages[pathname] || COMPLIANT_DARK_HTML);
  });

  const makeExp = (name, routePath) =>
    writeJson(path.join(work, `${name}.json`), {
      schema_version: 1,
      name,
      status: "approved",
      goal: `Verify ${name}`,
      path: routePath,
      read: { heading: { css: "h1", prop: "text" } },
      steps: [{ id: "h1", do: "expect", read: "heading", matches: "^Campaign overview$" }],
    });

  const okExp = makeExp("ok-walk", "/ok");
  const okRun = await runExperience([okExp, "--base", base, "--sizes", "phone", "--themes", "dark", "--out", path.join(work, "out-ok"), "--app"]);
  assert.equal(okRun.code, 0, okRun.stderr);
  assert.equal(okRun.ledger.result.ok, true);
  assert.equal(okRun.ledger.result.ergonomics_violations, 0);
  const [okEntry] = okRun.ledger.experiences;
  assert.equal(okEntry.page.low_contrast.length, 0);
  assert.equal(okEntry.page.blur.primary_cta.dominant, true);

  for (const [slug, routePath, expectedProblem] of [
    ["dead-walk", "/dead", /dead control/],
    ["squint-walk", "/squint", /8px blur squint primary-CTA dominance failed/],
    ["tap-walk", "/small-crowded", /44x44px tap target invariant failed/],
    ["leak-walk", "/leak", /leaked internal engineering token/],
  ]) {
    const expFile = makeExp(slug, routePath);
    const outDir = path.join(work, `out-${slug}`);
    const run = await runExperience([expFile, "--base", base, "--sizes", "phone", "--themes", "dark", "--out", outDir, "--app"]);
    assert.equal(run.code, 1, `${slug} should exit 1 in --app mode`);
    assert.equal(run.ledger.result.ok, false);
    assert.ok(run.ledger.result.ergonomics_violations > 0, `${slug} expected ergonomics_violations > 0`);

    // Also prove check-handoff.js --app fails closed on the resulting ledger
    const runDir = run.line.run_dir;
    const brandFile = writeJson(path.join(work, `${slug}-brand.json`), { name: "synthetic" });
    const funnelFile = writeJson(path.join(work, `${slug}-funnel.json`), {
      schema_version: 1,
      name: "workspace",
      goal: "Check app ergonomics",
      surface: "app",
      stages: [{ id: "overview", paths: [routePath], experiences: [slug] }],
    });
    writeJson(path.join(runDir, "stage-data.json"), { funnels: {} });
    writeJson(path.join(runDir, "windows.json"), []);
    writeJson(path.join(runDir, "findings.json"), []);
    writeJson(path.join(runDir, "decisions.json"), { review_id: run.ledger.review_id, inspections: [], decisions: [] });
    const handoffFile = writeJson(path.join(runDir, "handoff.json"), {
      schema_version: 1,
      brand: "synthetic",
      brand_pack: brandFile,
      funnel: "workspace",
      funnel_file: funnelFile,
      stage: "overview",
      run_dir: runDir,
      stage_data: "stage-data.json",
      ledgers: ["ledger.json"],
      windows: "windows.json",
      findings: "findings.json",
      picked: [],
    });
    const handoffOut = await runScript("check-handoff.js", [handoffFile, "--app"]);
    assert.equal(handoffOut.code, 2, `${slug} handoff must exit 2`);
    const parsed = JSON.parse(handoffOut.stdout.trim().split("\n").at(-1));
    assert.equal(parsed.ok, false);
    assert.ok(parsed.problems.some((p) => expectedProblem.test(p)), `${slug} problems: ${parsed.problems.join(" | ")}`);
  }
});
