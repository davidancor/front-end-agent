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
const definitions = Object.entries(states).map(([state, ids]) => ({
  schema_version: 1, name: `review-${state}`, status: "approved", goal: "Review the selected version", path: "/review",
  read: Object.fromEntries(ids.map((id) => [id, { css: `#${id}`, prop: "text" }])),
  steps: ids.map((id) => ({ id, do: "expect", read: id, matches: "^Confirmed$" })),
}));
const sizes = { phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 800 } };
const baseline = {
  driver: { tool: "playwright", version: "1.63.0", from: "plugin", fallback_reason: null, launches: 1 },
  experiences: definitions.flatMap(({ name, status, goal, path, steps }) =>
    Object.entries(sizes).map(([size, viewport]) => ({
      name, status, goal, path, size, viewport, theme: "dark",
      expectations: steps.map(({ id, read, matches }) => ({ step: id, read, matches, value: "Confirmed", state: "pass" })),
      totals: { steps: 8, clicks: 2, keys: 2, scroll_px: 0, scroll_screens: 0 },
      steps: [], windows: [],
    }))),
};
const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));

function compare({ before = structuredClone(baseline), after = structuredClone(baseline), app = true, expected = definitions, missingFlag = false } = {}) {
  const dir = fs.mkdtempSync(path.join(root, "pair-"));
  for (const side of ["before", "after", "expected"]) fs.mkdirSync(path.join(dir, side));
  write(path.join(dir, "before", "ledger.json"), before);
  write(path.join(dir, "after", "ledger.json"), after);
  expected.forEach((exp, i) => write(path.join(dir, "expected", `${i}.json`), exp));
  const args = [script, path.join(dir, "before"), path.join(dir, "after")];
  if (app) args.push("--app");
  if (app && !missingFlag) args.push("--expected", path.join(dir, "expected"));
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
  assert.equal(rows.length, 8);
  assert.ok(rows.every((row) => row.changed === "same cost" && row.after.scroll_px === 0));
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

test("rejects scroll beyond the approved budget even when both runs match", () => {
  const run = structuredClone(baseline);
  const expected = structuredClone(definitions);
  expected[0].budget = { baseline: { scroll_screens: 1 } };
  run.experiences[0].totals.scroll_px = 1200;
  invalid(compare({ before: run, after: run, expected }), /scroll_screens budget/);
});

for (const [metric, more] of [["steps", 1], ["clicks", 1], ["keys", 1], ["scroll_px", 1200]]) {
  test(`fewer other actions cannot hide more ${metric}`, () => {
    const after = structuredClone(baseline);
    const totals = after.experiences[0].totals;
    totals[metric] += more;
    totals[metric === "clicks" ? "keys" : "clicks"] -= 1;
    const run = compare({ after });
    assert.equal(run.status, 1, run.stderr || run.stdout);
    const row = JSON.parse(run.stdout.split("\n")[0]);
    assert.equal(row.changed, "costlier");
    assert.equal(row.after[metric], totals[metric]);
  });
}

test("website comparisons reject missing and failed pairs", () => {
  const old = { name: "loading", size: "phone", theme: "dark", totals: { clicks: 1, keys: 0, scroll_px: 0 } };
  const before = { experiences: [old] };
  invalid(compare({ app: false, before, after: { experiences: [] } }), /missing/);
  const failed = { ...old, totals: { ...old.totals, clicks: 0 }, error: { message: "redirected to sign-in" } };
  invalid(compare({ app: false, before, after: { experiences: [failed] } }), /failed/);
});
