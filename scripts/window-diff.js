// Compare approved walks. Exit 0 when effort does not rise, 1 for regressions, and 2 for invalid evidence.
const fs = require("fs");
const path = require("path");
const { parseArgs, isDeepStrictEqual } = require("node:util");

const { totalsOf } = require("./lib/ledger");
const { validateVerification, approvedFields } = require("./lib/steps");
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
  return { walks, driver: ledger.driver, base: ledger.base };
}

function expectedWalks(file, app) {
  if (!file) throw new Error("Release comparison requires --expected <experience-file-or-dir>");
  const { loadInput } = require("./lib/load");
  const { experiences, problems } = loadInput(file);
  if (problems.length) throw new Error(problems.join("\n"));
  const expected = experiences.map(({ experience }) => {
    if (experience.status !== "approved") throw new Error(`${experience.name}: expected experience must be approved`);
    return experience;
  });
  if (!app) return expected;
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
  return expected;
}

function validateWalk(e, exp, key, app, base) {
  for (const field of ["status", "goal", "path"]) {
    if (e[field] !== exp[field]) throw new Error(`${key}: ${field} differs from the approved experience`);
  }
  const { width, height } = e.viewport || {};
  if (width !== widths[e.size] || !Number.isInteger(height) || height <= 0) throw new Error(`${key}: invalid viewport`);

  const checks = exp.steps.filter((s) => s.do === "expect" && (!s.only || s.only === e.size));
  const minimum = e.name.endsWith("-recoverable-error") ? 3 : 1;
  const distinct = new Set(checks.map(({ read, matches }) => JSON.stringify([read, matches])));
  if (app && distinct.size < minimum) throw new Error(`${key}: missing approved exit assertions`);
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

  const verification = exp.verification;
  if (!verification) throw new Error(`${key}: missing approved outcome proof`);
  validateVerification(exp, app);
  const applies = (step) => !step.only || step.only === e.size;
  if (!Array.isArray(e.steps) || e.steps.length !== exp.steps.length) throw new Error(`${key}: missing or unexpected steps`);
  for (const [i, step] of exp.steps.entries()) {
    const record = e.steps[i];
    if (record.id !== step.id || record.do !== step.do || !isDeepStrictEqual(record.on ?? null, step.on ?? null) ||
        Boolean(record.skipped) === applies(step)) throw new Error(`${key}: changed step ${step.id}`);
    validateCosts(record, windowMetrics, key);
    if (record.do === "setup" && !record.skipped && record.verified_preparation !== true) throw new Error(`${key}: unverified preparation`);
  }
  const { mode, prior, choice, step } = verification.first_visit;
  const visit = mode === "choices" ? { mode, choices: ["accept", "reject"], choice, step }
    : mode === "returning" ? { mode, prior: prior.value } : { mode };
  if (!isDeepStrictEqual(e.first_visit, visit) || (mode === "choices" && e.steps.find((s) => s.id === step)?.clicks !== 1)) {
    throw new Error(`${key}: missing first-visit coverage or consent choice`);
  }
  if (app && !isDeepStrictEqual(e.start, approvedFields(verification.start))) throw new Error(`${key}: missing authenticated start proof`);
  if (!Array.isArray(e.outcomes) || e.outcomes.length !== verification.outcomes.length) throw new Error(`${key}: missing or ambiguous outcome proof`);
  for (const [i, spec] of verification.outcomes.entries()) {
    const proof = e.outcomes[i];
    const index = exp.steps.findIndex((s) => s.id === spec.step);
    if (proof.step !== spec.step || proof.index !== index || !isDeepStrictEqual(proof.fields, approvedFields(spec.fields))) {
      throw new Error(`${key}: incorrect outcome proof at ${spec.step}`);
    }
    if (spec.kind === "persisted" && proof.reloaded !== true) throw new Error(`${key}: missing reload proof`);
    if (app && exp.name.endsWith("-recoverable-error") && i === e.outcomes.length - 1) {
      const retryIndex = exp.steps.findIndex((s) => s.id === (spec.save || spec.step));
      const beforeRetry = checks.filter((check) => exp.steps.indexOf(check) < retryIndex);
      const afterRetry = checks.some((check) => exp.steps.indexOf(check) > retryIndex);
      if (beforeRetry.length < 2 || !afterRetry) throw new Error(`${key}: missing ordered failure, retention or retry assertions`);
    }
    if (spec.destination) {
      const nav = proof.navigation;
      if (!nav || nav.kind !== spec.kind || nav.destination !== new URL(spec.destination, base).href ||
          !Number.isInteger(nav.tab) || nav.tab < 0 ||
          (spec.kind === "document" ? (!Number.isInteger(nav.status) || nav.status < 200 || nav.status >= 300) : nav.status !== undefined)) {
        throw new Error(`${key}: invalid destination or final document proof at ${spec.step}`);
      }
    }
  }

  const outcomeIds = new Set(verification.outcomes.map((o) => o.step));
  if (mode === "choices") outcomeIds.add(step);
  const checkpoints = exp.steps.flatMap((s, index) => applies(s) && (s.window || outcomeIds.has(s.id)) ? [{ id: s.id, index }] : []);
  const visits = [{ id: "arrive", index: -1 }, ...checkpoints];
  if (!Array.isArray(e.windows) || e.windows.length !== visits.length) throw new Error(`${key}: missing or unexpected visit`);
  validateCosts(e.totals, walkMetrics, key);
  const totals = totalsOf(e.steps, e.viewport);
  if (walkMetrics.some((metric) => !equalCost(totals[metric], e.totals[metric]))) throw new Error(`${key}: inconsistent effort counts`);
  let priorIndex = 0;
  for (const [i, w] of e.windows.entries()) {
    const { id, index } = visits[i];
    if (w.visit_id !== (i ? `${id}:1` : "@arrival") || w.opened_by !== id || typeof w.text !== "string") {
      throw new Error(`${key}: incorrect or ambiguous visit ${w.visit_id}`);
    }
    checkSegment(w.cost, e.steps.slice(priorIndex, index + 1), e.viewport, key);
    priorIndex = index + 1;
  }
  checkSegment(e.tail_cost, e.steps.slice(priorIndex), e.viewport, key);
}

const equalCost = (a, b) => Math.abs(a - b) < 1e-7;

function checkSegment(cost, records, viewport, key) {
  validateCosts(cost, windowMetrics, key);
  const actual = totalsOf(records, viewport);
  if (windowMetrics.some((metric) => !equalCost(actual[metric], cost[metric]))) throw new Error(`${key}: inconsistent visit or tail costs`);
}

function validateCosts(cost, metrics, key) {
  if (metrics.some((m) => !Number.isFinite(cost?.[m]) || cost[m] < 0)) {
    throw new Error(`${key}: missing or invalid effort counts`);
  }
}

function afterExperience(exp, app, shorter) {
  const route = shorter && exp.verification?.shorter_route;
  if (!route) return exp;
  const ids = new Set(route.steps.map((s) => s.id));
  const proof = exp.verification;
  const outcomes = proof.outcomes.filter((o) => ids.has(o.step));
  if (!ids.has(proof.outcomes.at(-1).step) || proof.outcomes.some((o) => o.kind === "persisted" && !ids.has(o.step)) ||
      (app && exp.name.endsWith("-recoverable-error") && exp.steps.some((s) => s.do === "expect" &&
        !route.steps.some((next) => isDeepStrictEqual(s, next))))) {
    throw new Error("Shorter route must retain its final result, saved outcomes and recovery assertions");
  }
  return { ...exp, steps: route.steps, verification: { ...proof, outcomes } };
}

function validateRuns(before, after, expected, app, shorter) {
  const { driver } = before;
  const identity = (d = {}) => [d.tool, d.version, d.from, d.fallback_reason];
  if (!["playwright", "puppeteer"].includes(driver?.tool) || !driver.version ||
      !isDeepStrictEqual(identity(driver), identity(after.driver))) throw new Error("missing or different driver");
  if (!before.base || before.base !== after.base) throw new Error("missing or different base environment");
  const routes = new Map();
  let count = 0;
  const names = new Set();
  for (const exp of expected) {
    if (names.has(exp.name)) throw new Error(`Duplicate approved walk ${exp.name}`);
    names.add(exp.name);
    const next = afterExperience(exp, app, shorter);
    for (const size of Object.keys(widths)) {
      for (const theme of exp.verification?.themes || ["dark", "light"]) {
        const key = keyOf({ name: exp.name, size, theme });
        const a = before.walks.get(key);
        const b = after.walks.get(key);
        if (!a || !b) throw new Error(`missing required walk ${key}`);
        validateWalk(a, exp, key, app, before.base);
        validateWalk(b, next, key, app, after.base);
        if (!isDeepStrictEqual(a.viewport, b.viewport)) throw new Error(`${key}: different viewport`);
        const finalResult = (walk) => {
          const { fields, navigation, reloaded } = walk.outcomes.at(-1);
          return { fields, destination: navigation?.destination, reloaded };
        };
        if (!isDeepStrictEqual(finalResult(a), finalResult(b))) throw new Error(`${key}: different final result`);
        routes.set(key, next === exp ? null : exp.verification.shorter_route);
        count++;
      }
    }
  }
  if (shorter && ![...routes.values()].some(Boolean)) throw new Error("missing approved shorter route");
  if (before.walks.size !== count || after.walks.size !== count) throw new Error("unexpected walk outside the required matrix");
  return routes;
}

function costChange(a, b, metrics) {
  if (metrics.some((key) => b[key] > a[key])) return "costlier";
  return metrics.some((key) => b[key] < a[key]) ? "cheaper" : "same cost";
}

const firstLines = (windows) => {
  const said = sayLines(windows);
  return new Map(windows.map((w) => [w, said.get(w)[0] || ""]));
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

function compare(beforeDir, afterDir, expected, app, shorter) {
  const before = walksOf(beforeDir);
  const after = walksOf(afterDir);
  const routes = expected && validateRuns(before, after, expected, app, shorter);
  for (const key of new Set([...before.walks.keys(), ...after.walks.keys()])) {
    if (!before.walks.has(key) || !after.walks.has(key)) throw new Error(`missing walk pair ${key}`);
  }
  if (!before.walks.size) throw new Error("missing walk pairs");
  const rows = [];
  const whole = (e) => ({ windows: (e.windows || []).length, taps_and_keys: effort(e.totals),
    ...Object.fromEntries(walkMetrics.filter((key) => e.totals[key] !== undefined).map((key) => [key, e.totals[key]])) });
  const sumCosts = (windows) => Object.fromEntries(windowMetrics.map((key) => [key, windows.reduce((sum, w) => sum + w.cost[key], 0)]));
  for (const [walk, oldWalk] of before.walks) {
    const nowWalk = after.walks.get(walk);
    const old = oldWalk.windows || [];
    const now = nowWalk.windows || [];
    const oldLines = firstLines(old);
    const newLines = firstLines(now);
    const tapped = tappedNames(oldWalk);
    const route = routes?.get(walk);
    const metrics = expected ? walkMetrics : walkMetrics.filter((metric) => oldWalk.totals[metric] !== undefined || nowWalk.totals[metric] !== undefined);
    validateCosts(oldWalk.totals, metrics, walk);
    validateCosts(nowWalk.totals, metrics, walk);
    rows.push({ walk, window: "whole walk", changed: costChange(oldWalk.totals, nowWalk.totals, metrics), before: whole(oldWalk), after: whole(nowWalk) });

    const pairs = [];
    if (route) {
      const retained = new Map(Object.entries(route.retained));
      const mapped = old.filter((w) => retained.has(w.visit_id)).map((w) => retained.get(w.visit_id));
      const consentId = oldWalk.first_visit.mode === "choices" && `${oldWalk.first_visit.step}:1`;
      if (retained.size >= old.length || retained.size !== mapped.length ||
          !isDeepStrictEqual(mapped, now.map((w) => w.visit_id)) ||
          retained.get("@arrival") !== "@arrival" || retained.get(old.at(-1).visit_id) !== now.at(-1).visit_id ||
          (consentId && retained.get(consentId) !== consentId)) {
        throw new Error(`${walk}: missing or ambiguous approved visit mapping`);
      }
      let start = 0;
      for (const [i, a] of old.entries()) {
        const b = now.find((v) => v.visit_id === retained.get(a.visit_id));
        if (!b) {
          rows.push({ walk, window: labelOf(a), visit_id: a.visit_id, changed: "approved removal", approval: route.change, before: { cost: a.cost, first_line: oldLines.get(a) }, after: null });
          continue;
        }
        pairs.push([a, b, sumCosts(old.slice(start, i + 1))]);
        start = i + 1;
      }
    } else if (expected) {
      pairs.push(...old.map((w, i) => [w, now[i], w.cost]));
    } else {
      const used = new Set();
      for (const a of old) {
        const b = now.find((w) => !used.has(w) && (a.visit_id ? a.visit_id === w.visit_id : labelOf(a) === labelOf(w)));
        if (b) used.add(b);
        pairs.push([a, b, a.cost]);
      }
      for (const b of now.filter((w) => !used.has(w))) pairs.push([null, b, null]);
    }

    const moveRows = [];
    for (const [a, b, priorCost] of pairs) {
      const window = labelOf(a || b);
      const identity = (a || b).visit_id ? { visit_id: (a || b).visit_id, after_visit_id: b?.visit_id } : {};
      if (a) validateCosts(priorCost, windowMetrics, walk);
      if (b) validateCosts(b.cost, windowMetrics, walk);
      const changed = !a ? "new" : !b ? "gone" : costChange(priorCost, b.cost, windowMetrics);
      rows.push({ walk, window, ...identity, changed, before: a ? { cost: priorCost, ...(route && { visit_cost: a.cost }), first_line: oldLines.get(a) } : null, after: b ? { cost: b.cost, first_line: newLines.get(b) } : null });
      if (a && b) for (const m of moves(a, b, tapped)) moveRows.push({ walk, window, ...identity, ...m });
    }
    if (expected) {
      rows.push({ walk, window: "after last visit", changed: costChange(oldWalk.tail_cost, nowWalk.tail_cost, windowMetrics), before: oldWalk.tail_cost, after: nowWalk.tail_cost });
    }
    rows.push(...moveRows);
  }
  return rows;
}

try {
  const { values, positionals } = parseArgs({
    options: { app: { type: "boolean" }, expected: { type: "string" }, shorter: { type: "boolean" }, historical: { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals.length !== 2 || (values.historical && (values.expected || values.app || values.shorter))) {
    throw new Error("usage: node window-diff.js <before-run-dir> <after-run-dir> [--app] --expected <experience-file-or-dir> [--shorter]");
  }
  const [beforeDir, afterDir] = positionals;
  const expected = values.historical ? null : expectedWalks(values.expected, values.app);
  const rows = compare(path.resolve(beforeDir), path.resolve(afterDir), expected, values.app, values.shorter);
  if (values.historical) console.error("Historical comparison only. Release evidence was not verified.");
  rows.forEach((row) => console.log(JSON.stringify(row)));
  process.exitCode = rows.some((r) => r.changed === "costlier") ? 1 : 0;
} catch (e) {
  console.error(e.message || e);
  process.exitCode = 2;
}
