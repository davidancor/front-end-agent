// Compares matching walks and windows from two runs.
// node window-diff.js <before-run-dir> <after-run-dir> [--app --expected <experience-dir>]
// Stdout is one JSON line per window: walk, window, before and after cost, first line, and what changed.
// After a walk's cost rows, a control that moved or left the screen gets a row of its own.
// A window can go when a fix merges two screens, so gone is reported, not failed.
// Exit 0 for no cost regression, 1 for increased cost, and 2 for invalid evidence.
const fs = require("fs");
const path = require("path");
const { parseArgs, isDeepStrictEqual } = require("node:util");

const { labelOf, sayLines } = require("./lib/window-text");
const keyOf = (e) => `${e.name} ${e.size}-${e.theme}`;
const effort = (c) => c.clicks + c.keys;
const states = ["empty", "loading", "populated", "recoverable-error"];
const widths = { phone: 375, desktop: 1280 };
const windowMetrics = ["clicks", "keys", "scroll_px"];
const walkMetrics = ["steps", ...windowMetrics];
// A primary control counts as moved when it travels farther than this. Other controls count only when their order changes.
const MOVE_PX = 8;

// The names a walk taps: the controls its click steps target. A move of one of these is a move of a primary control.
const tappedNames = (e) => new Set((e.steps || []).filter((s) => s.do === "click" && s.on && s.on.name).map((s) => s.on.name.toLowerCase()));

function walksOf(runDir) {
  const file = path.join(runDir, "ledger.json");
  if (!fs.existsSync(file)) throw new Error(`${runDir} holds no ledger.json`);
  const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(ledger.experiences)) throw new Error(`${runDir}: missing experiences`);
  if (ledger.result?.errors) throw new Error(`${runDir}: ledger reports failed walks`);
  const walks = new Map();
  for (const e of ledger.experiences) {
    const key = keyOf(e);
    if (walks.has(key)) throw new Error(`${runDir}: duplicate walk ${key}`);
    if (e.error) throw new Error(`${runDir}: failed walk ${key}`);
    walks.set(key, e);
  }
  return { walks, driver: ledger.driver };
}

function expectedWalks(dir) {
  if (!dir || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("--app requires --expected <experience-dir>");
  }
  const { loadInput } = require("./lib/load");
  const { experiences, problems } = loadInput(dir);
  if (problems.length) throw new Error(problems.join("\n"));
  const stem = new Set();
  for (const state of states) {
    const matches = experiences.filter(({ experience }) => experience.name.endsWith(`-${state}`));
    if (matches.length !== 1) {
      throw new Error(`--expected requires one experience ending in -${state}`);
    }
    stem.add(matches[0].experience.name.slice(0, -(state.length + 1)));
  }
  if (experiences.length !== states.length) throw new Error("--expected requires exactly four experiences");
  if (stem.size !== 1 || new Set(experiences.map(({ experience }) => experience.goal)).size !== 1) {
    throw new Error("--expected requires one name stem and one goal across all four states");
  }
  return experiences.map(({ experience }) => {
    if (experience.status !== "approved") throw new Error(`${experience.name}: expected experience must be approved`);
    return experience;
  });
}

function validateWalk(e, exp, key) {
  for (const field of ["status", "goal", "path"]) {
    if (e[field] !== exp[field]) throw new Error(`${key}: ${field} differs from the approved experience`);
  }
  const { width, height } = e.viewport || {};
  if (width !== widths[e.size] || !Number.isInteger(height) || height <= 0) throw new Error(`${key}: invalid viewport`);

  const checks = exp.steps.filter((s) => s.do === "expect" && (!s.only || s.only === e.size));
  const minimum = e.name.endsWith("-recoverable-error") ? 3 : 1;
  // The approved fixture supplies the failure, input retention and successful retry checks.
  const distinct = new Set(checks.map(({ read, matches }) => JSON.stringify([read, matches])));
  if (distinct.size < minimum) throw new Error(`${key}: missing approved exit assertions`);
  const recorded = e.expectations || [];
  const byStep = new Map(recorded.map((r) => [r.step, r]));
  if (byStep.size !== recorded.length || recorded.some((r) => r.state !== "pass")) {
    throw new Error(`${key}: duplicate or failed assertion`);
  }
  for (const check of checks) {
    const proof = byStep.get(check.id);
    if (proof?.read !== check.read || proof.matches !== check.matches ||
        typeof proof.value !== "string" || !new RegExp(check.matches, "i").test(proof.value)) {
      throw new Error(`${key}: missing or changed assertion ${check.id}`);
    }
  }

  validateCosts(e.totals, walkMetrics, key);
  const scrollBudget = exp.budget?.baseline?.scroll_screens;
  const scrollScreens = Math.round((e.totals.scroll_px / height) * 10) / 10;
  if (scrollBudget !== undefined && scrollScreens > scrollBudget) throw new Error(`${key}: exceeds approved scroll_screens budget`);
  for (const w of e.windows || []) validateCosts(w.cost, windowMetrics, key);
}

function validateCosts(cost, metrics, key) {
  if (metrics.some((m) => !Number.isFinite(cost?.[m]) || cost[m] < 0)) {
    throw new Error(`${key}: missing or invalid effort counts`);
  }
}

function validateApp(before, after, expected) {
  const { driver } = before;
  const identity = (d = {}) => [d.tool, d.version, d.from, d.fallback_reason];
  if (!["playwright", "puppeteer"].includes(driver?.tool) || !driver.version ||
      !isDeepStrictEqual(identity(driver), identity(after.driver))) {
    throw new Error("missing or different driver");
  }
  const all = [...before.walks.values(), ...after.walks.values()];
  const themes = new Set(all.map((e) => e.theme));
  if (!themes.size || [...themes].some((t) => t !== "light" && t !== "dark")) throw new Error("missing or invalid theme");
  for (const exp of expected) {
    for (const size of Object.keys(widths)) {
      for (const theme of themes) {
        const key = keyOf({ name: exp.name, size, theme });
        const a = before.walks.get(key);
        const b = after.walks.get(key);
        if (!a || !b) throw new Error(`missing required walk ${key}`);
        validateWalk(a, exp, key);
        validateWalk(b, exp, key);
        if (!isDeepStrictEqual(a.viewport, b.viewport)) throw new Error(`${key}: different viewport`);
      }
    }
  }
  const count = expected.length * Object.keys(widths).length * themes.size;
  if (before.walks.size !== count || after.walks.size !== count) throw new Error("unexpected walk outside the required matrix");
}

function costChange(a, b, metrics) {
  if (!metrics) return effort(b) > effort(a) ? "costlier" : effort(b) < effort(a) ? "cheaper" : "same cost";
  if (metrics.some((key) => b[key] > a[key])) return "costlier";
  return metrics.some((key) => b[key] < a[key]) ? "cheaper" : "same cost";
}

const firstLines = (windows) => {
  const said = sayLines(windows);
  return new Map(windows.map((w) => [labelOf(w), said.get(w)[0] || ""]));
};

// order counts only the controls both windows hold, so a new control does not move every later one.
// A ledger with no x and y never reports a move.
function keyedControls(controls) {
  const seen = {};
  return new Map((controls || []).map((c) => {
    const base = `${c.role}|${c.name.toLowerCase()}`;
    seen[base] = (seen[base] ?? -1) + 1;
    return [`${base}|${seen[base]}`, c];
  }));
}

const placed = (c) => Number.isFinite(c.x) && Number.isFinite(c.y);

function moves(a, b, tapped) {
  const before = keyedControls(a.controls);
  const after = keyedControls(b.controls);
  const rank = (map) => new Map([...map.keys()].filter((k) => before.has(k) && after.has(k)).map((k, i) => [k, i]));
  const rankBefore = rank(before);
  const rankAfter = rank(after);
  const rows = [];
  for (const [key, was] of before) {
    const primary = tapped.has(was.name.toLowerCase());
    const label = `${was.role} ${was.name}`;
    if (!after.has(key)) {
      if (!placed(was)) continue;
      rows.push({ control: label, primary, changed: "control left the screen", px: null, before: { order: [...before.keys()].indexOf(key), x: was.x, y: was.y }, after: { order: null, x: null, y: null } });
      continue;
    }
    const now = after.get(key);
    if (!placed(was) || !placed(now)) continue;
    const px = Math.round(Math.hypot(now.x - was.x, now.y - was.y));
    const reordered = rankBefore.get(key) !== rankAfter.get(key);
    if (reordered || (primary && px > MOVE_PX)) rows.push({ control: label, primary, changed: "control moved", px, before: { order: rankBefore.get(key), x: was.x, y: was.y }, after: { order: rankAfter.get(key), x: now.x, y: now.y } });
  }
  return rows;
}

function compare(beforeDir, afterDir, expected) {
  const before = walksOf(beforeDir);
  const after = walksOf(afterDir);
  if (expected) validateApp(before, after, expected);
  for (const key of new Set([...before.walks.keys(), ...after.walks.keys()])) {
    if (!before.walks.has(key) || !after.walks.has(key)) throw new Error(`missing walk pair ${key}`);
  }
  if (!before.walks.size) throw new Error("missing walk pairs");
  const rows = [];
  const whole = (e) => ({
    windows: (e.windows || []).length,
    taps_and_keys: effort(e.totals),
    ...(expected && Object.fromEntries(walkMetrics.map((key) => [key, e.totals[key]]))),
  });
  for (const [walk, oldWalk] of before.walks) {
    const nowWalk = after.walks.get(walk);
    const old = oldWalk.windows || [];
    const now = nowWalk.windows || [];
    const oldLines = firstLines(old);
    const newLines = firstLines(now);
    const labels = [...new Set([...old.map(labelOf), ...now.map(labelOf)])];
    rows.push({ walk, window: "whole walk", changed: costChange(oldWalk.totals, nowWalk.totals, expected && walkMetrics), before: whole(oldWalk), after: whole(nowWalk) });
    for (const window of labels) {
      const a = old.find((w) => labelOf(w) === window);
      const b = now.find((w) => labelOf(w) === window);
      const changed = !a ? "new" : !b ? "gone" : costChange(a.cost, b.cost, expected && windowMetrics);
      rows.push({ walk, window, changed, before: a ? { cost: a.cost, first_line: oldLines.get(window) } : null, after: b ? { cost: b.cost, first_line: newLines.get(window) } : null });
    }
    const tapped = tappedNames(oldWalk);
    for (const w of old) {
      const v = now.find((x) => labelOf(x) === labelOf(w));
      if (!v) continue;
      for (const m of moves(w, v, tapped)) rows.push({ walk, window: labelOf(w), ...m });
    }
  }
  return rows;
}

try {
  const { values, positionals } = parseArgs({
    options: { app: { type: "boolean" }, expected: { type: "string" } },
    allowPositionals: true,
  });
  if (positionals.length !== 2 || (!values.app && values.expected !== undefined)) {
    throw new Error("usage: node window-diff.js <before-run-dir> <after-run-dir> [--app --expected <experience-dir>]");
  }
  const [beforeDir, afterDir] = positionals;
  const expected = values.app ? expectedWalks(values.expected) : null;
  const rows = compare(path.resolve(beforeDir), path.resolve(afterDir), expected);
  rows.forEach((row) => console.log(JSON.stringify(row)));
  process.exitCode = rows.some((r) => r.changed === "costlier") ? 1 : 0;
} catch (e) {
  console.error(e.message || e);
  process.exitCode = 2;
}
