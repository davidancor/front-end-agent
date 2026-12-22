const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "window-diff-fixtures-"));
const script = path.join(__dirname, "..", "window-diff.js");
const states = {
  empty: ["next-action"],
  loading: ["pending", "settled-once"],
  populated: ["persisted-result"],
  "recoverable-error": ["failure-explained", "input-retained", "retry-succeeded"],
};
const workIdentity = { actor: { css: "#actor", value: "actor-1" }, workspace: { css: "#workspace", value: "workspace-1" } };
const savedFields = {
  ...workIdentity, provider: { css: "#provider", value: "HubSpot" }, object: { css: "#object", value: "contact-1" },
  version: { css: "#version", value: "v2" }, outcome: { css: "#result", value: "Saved" },
};
const readFields = (fields) => Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, spec.value]));
const definitions = Object.entries(states).map(([state, ids]) => {
  const persists = ["populated", "recoverable-error"].includes(state);
  const check = (id) => ({ id, do: "expect", read: id, matches: "^Confirmed$" });
  return {
    schema_version: 1, name: `review-${state}`, status: "approved", goal: "Review the selected version", path: "/review",
    read: Object.fromEntries(ids.map((id) => [id, { css: `#${id}`, prop: "text" }])),
    steps: [
      ...ids.filter((id) => id !== "retry-succeeded").map(check),
      { id: "act", do: "click", on: { css: "#action" } },
      ...(persists ? [{ id: "reload", do: "reload" }] : []),
      ...(state === "recoverable-error" ? [check("retry-succeeded")] : []),
      { id: "tail", do: "press", key: "Tab" },
    ],
    verification: {
      first_visit: { mode: "none", banner: "#consent" }, start: workIdentity, themes: ["dark"],
      outcomes: [persists ? { step: "reload", save: "act", kind: "persisted", fields: savedFields } :
        { step: "act", kind: "state", fields: { result: { css: "#result", value: "Confirmed" } } }],
    },
  };
});
const sizes = { phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 800 } };
const cost = (clicks = 0, keys = 0, scroll_px = 0) => ({ clicks, keys, scroll_px });
const visit = (id, n, counts, window = id) => ({
  n, visit_id: n === 1 ? "@arrival" : `${id}:1`, opened_by: id, window, text: "Results", cost: counts,
});
const base = "http://localhost:3000";
const baseline = {
  base,
  driver: { tool: "playwright", version: "1.63.0", from: "plugin", fallback_reason: null, launches: 1 },
  experiences: definitions.flatMap(({ name, status, goal, path, steps, verification }) =>
    Object.entries(sizes).map(([size, viewport]) => {
      const outcome = verification.outcomes[0];
      return {
        name, status, goal, path, size, viewport, theme: "dark",
        expectations: steps.filter((s) => s.do === "expect").map(({ id, read, matches }) => ({ step: id, read, matches, value: "Confirmed", state: "pass" })),
        totals: { steps: steps.length, ...cost(1, 1) },
        steps: steps.map((step) => ({ ...step, ...cost(Number(step.id === "act"), Number(step.id === "tail")) })),
        windows: [visit("arrive", 1, cost()), visit(outcome.step, 2, cost(1))],
        tail_cost: cost(0, 1), start: readFields(workIdentity), first_visit: { mode: "none" },
        outcomes: [{ step: outcome.step, index: steps.findIndex((s) => s.id === outcome.step),
          fields: readFields(outcome.fields), ...(outcome.kind === "persisted" && { reloaded: true }) }],
      };
    })),
};
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));

function compare({ before = structuredClone(baseline), after = structuredClone(baseline), app = true, expected = definitions, missingFlag = false, shorter = false } = {}) {
  const dir = fs.mkdtempSync(path.join(root, "pair-"));
  for (const side of ["before", "after", "expected"]) fs.mkdirSync(path.join(dir, side));
  write(path.join(dir, "before", "ledger.json"), before);
  write(path.join(dir, "after", "ledger.json"), after);
  expected.forEach((exp, i) => write(path.join(dir, "expected", `${i}.json`), exp));
  const args = [script, path.join(dir, "before"), path.join(dir, "after")];
  if (app) args.push("--app");
  if (shorter) args.push("--shorter");
  if (!missingFlag) args.push("--expected", path.join(dir, "expected"));
  return spawnSync(process.execPath, args, { encoding: "utf8" });
}

function invalid(run, message) {
  assert.equal(run.status, 2, run.stderr || run.stdout);
  assert.match(run.stderr, message);
  assert.equal(run.stdout, "");
}

test("compares every approved state and both viewports", () => {
  const run = compare();
  assert.equal(run.status, 0, run.stderr);
  const rows = run.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(rows.length, 32);
  assert.ok(rows.every((row) => row.changed === "same cost"));
});

test("requires an approved four-state directory", () => {
  invalid(compare({ missingFlag: true }), /--expected/);
  invalid(compare({ expected: definitions.slice(0, 3) }), /recoverable-error/);
  invalid(compare({ expected: definitions.map((e) => ({ ...e, status: "proposed" })) }), /approved/);
  const differentTask = definitions.map((e) => ({ ...e }));
  differentTask[0].goal = "A different task";
  invalid(compare({ expected: differentTask }), /one goal/);
});

for (const [name, mutate, message] of [
  ["missing state", (l) => l.experiences.splice(0, 2), /missing/],
  ["absent desktop", (l) => { l.experiences = l.experiences.filter((e) => e.size === "phone"); }, /missing/],
  ["duplicate pair", (l) => l.experiences.push(l.experiences[0]), /duplicate/],
  ["expired session", (l) => { l.experiences[0].error = { message: "redirected to sign-in" }; }, /failed/],
  ["drifted exit", (l) => { l.experiences[0].expectations[0].state = "drifted"; }, /assertion/],
  ["known exit", (l) => { l.experiences[0].expectations[0].state = "known"; }, /assertion/],
  ["weakened assertion", (l) => { l.experiences[0].expectations[0].matches = ".*"; }, /assertion/],
  ["mismatched observed exit", (l) => { l.experiences[0].expectations[0].value = "Sign in"; }, /assertion/],
  ["missing retry check", (l) => l.experiences.at(-1).expectations.pop(), /assertion/],
  ["different goal", (l) => { l.experiences[0].goal = "A different task"; }, /goal/],
  ["different viewport height", (l) => { l.experiences[0].viewport.height -= 1; }, /viewport/],
  ["different theme", (l) => { l.experiences[0].theme = "light"; }, /missing/],
  ["different driver version", (l) => { l.driver.version = "1.62.0"; }, /driver/],
]) {
  test(`rejects ${name} before scoring`, () => {
    const after = structuredClone(baseline);
    mutate(after);
    invalid(compare({ after }), message);
  });
}

test("rejects the same missing state in both runs", () => {
  const run = structuredClone(baseline);
  run.experiences.splice(0, 2);
  invalid(compare({ before: run, after: run }), /missing/);
});

test("rejects missing or inconsistent counters", () => {
  const after = structuredClone(baseline);
  delete after.experiences[0].tail_cost.keys;
  invalid(compare({ after }), /counts/);
  after.experiences[0].tail_cost.keys = 2;
  invalid(compare({ after }), /inconsistent/);
});

for (const metric of ["clicks", "keys", "scroll_px"]) {
  test(`fewer other actions cannot hide more ${metric}`, () => {
    const after = structuredClone(baseline);
    const entry = after.experiences[0];
    const other = metric === "clicks" ? "keys" : "clicks";
    const lost = entry.steps.find((step) => step[other] === 1);
    const added = entry.steps.at(-1);
    for (const count of [lost, entry.totals, other === "keys" ? entry.tail_cost : entry.windows[1].cost]) count[other]--;
    for (const count of [added, entry.totals, entry.tail_cost]) count[metric] += metric === "scroll_px" ? 1600 : 1;
    const run = compare({ after });
    assert.equal(run.status, 1, run.stderr || run.stdout);
    const row = JSON.parse(run.stdout.split("\n")[0]);
    assert.equal(row.changed, "costlier");
    assert.equal(row.after[metric], entry.totals[metric]);
  });
}

test("website comparisons reject missing and failed pairs", () => {
  const old = { name: "loading", size: "phone", theme: "dark", totals: { clicks: 1, keys: 0, scroll_px: 0 } };
  const before = { experiences: [old] };
  invalid(compare({ app: false, before, after: { experiences: [] } }), /missing/);
  const failed = { ...old, totals: { ...old.totals, clicks: 0 }, error: { message: "redirected to sign-in" } };
  invalid(compare({ app: false, before, after: { experiences: [failed] } }), /failed/);
});

test("historical matching runs cannot pass release verification", () => {
  const expected = definitions.map(({ verification, ...definition }) => definition);
  invalid(compare({ expected }), /proof|outcome/);
});

test("public release comparison accepts an expected directory", () => {
  const run = compare({ app: false, expected: [publicDefinition], before: publicLedger(), after: publicLedger() });
  assert.equal(run.status, 0, run.stderr);
});

const publicDefinition = {
  schema_version: 1, name: "returns", status: "approved", goal: "Read the returns policy", path: "/",
  steps: [{ id: "returns", do: "click", on: { css: "#returns" }, window: "returns" }],
  verification: {
    first_visit: { mode: "none", banner: "#consent" }, themes: ["dark"],
    outcomes: [{ step: "returns", kind: "document", destination: "/returns", fields: { result: { css: "#result", value: "Returns policy" } } }],
  },
};
function publicLedger() {
  return {
    base: "http://localhost:3000", driver: baseline.driver,
    experiences: Object.entries(sizes).map(([size, viewport]) => ({
      name: "returns", status: "approved", goal: publicDefinition.goal, path: "/", size, viewport, theme: "dark",
      totals: { steps: 1, clicks: 1, keys: 0, scroll_px: 0 },
      steps: [{ id: "returns", do: "click", on: { css: "#returns" }, clicks: 1, keys: 0, scroll_px: 0 }],
      first_visit: { mode: "none" },
      outcomes: [{ step: "returns", index: 0, fields: { result: "Returns policy" }, navigation: { kind: "document", destination: "http://localhost:3000/returns", status: 200, tab: 0 } }],
      windows: [
        { n: 1, visit_id: "@arrival", opened_by: "arrive", text: "Returns", cost: { clicks: 0, keys: 0, scroll_px: 0 } },
        { n: 2, visit_id: "returns:1", opened_by: "returns", window: "returns", text: "Returns", cost: { clicks: 1, keys: 0, scroll_px: 0 } },
      ],
      tail_cost: { clicks: 0, keys: 0, scroll_px: 0 },
    })),
  };
}

for (const [name, mutate] of [
  ["Salesforce instead of HubSpot", (proof) => { proof.fields.provider = "Salesforce"; }],
  ["different workspace", (proof) => { proof.fields.workspace = "workspace-2"; }],
  ["different object", (proof) => { proof.fields.object = "contact-2"; }],
  ["different version", (proof) => { proof.fields.version = "v3"; }],
  ["pre-reload result", (proof) => { proof.index--; }],
  ["missing reload", (proof) => { delete proof.reloaded; }],
]) {
  test(`rejects saved proof for ${name} even when both runs match`, () => {
    const ledger = structuredClone(baseline);
    mutate(ledger.experiences.find((e) => e.name.endsWith("-populated")).outcomes[0]);
    invalid(compare({ before: ledger, after: ledger }), /outcome|reload/);
  });
}

const publicCompare = (before, after, expected = publicDefinition, options = {}) =>
  compare({ app: false, expected: [expected], before, after, ...options });

for (const [name, mutate] of [
  ["same wrong destination", (proof) => { proof.navigation.destination = base + "/privacy"; }],
  ["unexpected redirect", (proof) => { proof.navigation.destination = "https://example.test/returns"; }],
  ["404 document", (proof) => { proof.navigation.status = 404; }],
  ["200 error page", (proof) => { proof.fields.result = "Page unavailable"; }],
  ["missing final response", (proof) => { delete proof.navigation.status; }],
  ["missing result", (proof) => { delete proof.fields.result; }],
]) {
  test(`public release rejects ${name} with identical headings and effort`, () => {
    const ledger = publicLedger();
    mutate(ledger.experiences[0].outcomes[0]);
    invalid(publicCompare(ledger, ledger), /destination|outcome/);
  });
}

test("in-page result and same-document navigation use different proof", () => {
  const expected = structuredClone(publicDefinition);
  const run = publicLedger();
  expected.verification.outcomes[0].kind = "same-document";
  expected.verification.outcomes[0].destination = "/#returns";
  for (const entry of run.experiences) entry.outcomes[0].navigation = { kind: "same-document", tab: 0, destination: base + "/#returns" };
  assert.equal(publicCompare(run, run, expected).status, 0);
  run.experiences[0].outcomes[0].navigation.status = 200;
  invalid(publicCompare(run, run, expected), /document/);
  expected.verification.outcomes[0].kind = "state";
  delete expected.verification.outcomes[0].destination;
  for (const entry of run.experiences) delete entry.outcomes[0].navigation;
  assert.equal(publicCompare(run, run, expected).status, 0);
});

for (const alternate of ["results", "results-again"]) {
  test(`detects the second Results visit regression with label ${alternate}`, () => {
    const exp = structuredClone(publicDefinition);
    const step = (id, window) => ({ id, do: "scroll", px: 800, window });
    exp.steps.unshift(step("first", "results"), step("second", alternate));
    const before = publicLedger();
    for (const w of before.experiences) {
      w.steps.unshift(...exp.steps.slice(0, 2).map((s) => ({ ...s, ...cost() })));
      w.windows.splice(1, 0, visit("first", 2, cost(), "results"), visit("second", 3, cost(), alternate));
      w.windows[3].cost.scroll_px = w.steps[2].scroll_px = w.totals.scroll_px = 800;
      w.windows[3].n = 4;
      w.totals.steps = 3;
      w.outcomes[0].index = 2;
    }
    const after = structuredClone(before);
    after.experiences[0].windows[2].cost.scroll_px = after.experiences[0].steps[1].scroll_px = 800;
    after.experiences[0].windows[3].cost.scroll_px = after.experiences[0].steps[2].scroll_px = 0;
    const diff = publicCompare(before, after, exp);
    assert.equal(diff.status, 1, diff.stderr);
    const rows = diff.stdout.trim().split("\n").map(JSON.parse).filter((r) => r.walk.includes("phone") && r.visit_id !== "@arrival" && r.visit_id);
    assert.deepEqual(rows.map((r) => [r.window, r.visit_id, r.changed]), [
      ["results", "first:1", "same cost"], [alternate, "second:1", "costlier"], ["returns", "returns:1", "cheaper"],
    ]);
    after.experiences[0].windows[2].visit_id = "first:1";
    invalid(publicCompare(before, after, exp), /ambiguous visit/);
  });
}

test("approved Settings removal compares the full segment and preserves the final result", () => {
  const expected = structuredClone(publicDefinition);
  const before = publicLedger();
  const direct = structuredClone(expected.steps);
  const setting = { id: "settings", do: "click", window: "settings", on: { css: "#settings" } };
  expected.steps.unshift(setting);
  expected.verification.shorter_route = { change: "Open Returns directly", steps: direct,
    retained: { "@arrival": "@arrival", "returns:1": "returns:1" } };
  for (const w of before.experiences) {
    w.steps.unshift({ ...setting, ...cost(1) });
    w.windows.splice(1, 0, visit("settings", 2, cost(1)));
    w.outcomes[0].index = 1;
    w.totals.steps = w.totals.clicks = 2;
  }
  const after = publicLedger();
  invalid(publicCompare(before, after, expected), /steps/);
  const diff = publicCompare(before, after, expected, { shorter: true });
  assert.equal(diff.status, 0, diff.stderr);
  const rows = diff.stdout.trim().split("\n").map(JSON.parse).filter((r) => r.walk.includes("phone"));
  assert.equal(rows.find((r) => r.changed === "approved removal").before.cost.clicks, 1);
  assert.deepEqual(rows.filter((r) => r.visit_id === "returns:1").map((r) => [r.before.cost.clicks, r.after.cost.clicks]), [[2, 1]]);
  const entry = after.experiences[0];
  entry.totals.scroll_px = entry.steps[0].scroll_px = entry.windows[1].cost.scroll_px = 1600;
  assert.equal(publicCompare(before, after, expected, { shorter: true }).status, 1);
});
