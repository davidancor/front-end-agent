// The counting rules, the flag table, the expectation states, the budgets, and the ledger itself.
// Costs read the state of the target before the step acts. The steps table calls them.
const fs = require("fs");
const path = require("path");

const COSTS = {
  click: () => ({ clicks: 1, keys: 0 }),
  type: (step, facts) => ({ clicks: facts.focused ? 0 : 1, keys: step.text.length }),
  clear: (step, facts) => ({ clicks: facts.focused ? 0 : 1, keys: facts.value_length }),
  press: () => ({ clicks: 0, keys: 1 }),
  select: () => ({ clicks: 2, keys: 0 }),
  scroll: () => ({ clicks: 0, keys: 0 }),
};

const TAP_MIN_PX = { phone: 44, desktop: 24 };
const SLOW_TTI_MS = 3000;
const TEXT_INPUT_TYPES = ["text", "email", "tel"];

const FLAGS = {
  "below-first-screen": ({ scrolled }) => scrolled > 0,
  "small-target": ({ facts, size }) => Math.min(facts.width, facts.height) < TAP_MIN_PX[size.name],
  "zoom-on-focus": ({ facts, size }) => size.name === "phone" && (facts.tag === "input" || facts.tag === "select") && facts.font_size < 16,
  "no-autocomplete": ({ facts }) => facts.tag === "input" && TEXT_INPUT_TYPES.includes(facts.type) && (facts.autocomplete === null || String(facts.autocomplete).toLowerCase() === "off"),
  "retyped-default": ({ step, facts }) => (step.do === "clear" || step.do === "type") && facts.had_value,
  "digits-on-text-keyboard": ({ step, facts }) => step.do === "type" && facts.tag === "input" && facts.type === "text" && facts.inputmode === null && /^\d+$/.test(step.text),
  "no-effect": ({ effect }) => Boolean(effect) && effect.changed.length === 0,
};

// A tap's effect: the page facts before it and after it, and the names of the facts that differ.
function effectOf(before, after) {
  return { before, after, changed: Object.keys(before).filter((key) => before[key] !== after[key]) };
}

const VERDICTS = { ok: "ok", deadAfterFirst: "dead-after-first", dead: "dead" };
const WALK_FLAGS = { noCases: "no-cases" };

// taps holds the effects of the taps that happened, first tap first. dead: the first tap changed nothing, whatever a later tap did.
// dead-after-first: the first tap changed something and a later one did not.
function verdictOf(taps) {
  const idle = taps.map((tap) => tap.changed.length === 0);
  if (idle[0]) return VERDICTS.dead;
  if (idle.some(Boolean)) return VERDICTS.deadAfterFirst;
  return VERDICTS.ok;
}

function flagsFor(input) {
  if (!input.facts) return [];
  return Object.keys(FLAGS).filter((name) => FLAGS[name](input));
}

// Patterns ignore case, because innerText returns text as the CSS shows it.
// pass: the read matches. known: it does not, it matches today, and the step carries an open mark.
function judge(step, value) {
  const hit = (pattern) => new RegExp(pattern, "i").test(value);
  if (hit(step.matches)) return "pass";
  if (step.today !== undefined && step.open !== undefined && hit(step.today)) return "known";
  return "drifted";
}

// Verified preparation and skipped steps cost nothing. Historical setup costs include its actions.
function counted(records) {
  return records.flatMap((r) => {
    if (r.skipped || (r.do === "setup" && r.verified_preparation === true)) return [];
    if (r.do === "setup") return counted(r.steps);
    return r.do === "cases" ? counted(r.walks.flatMap((w) => w.steps)) : [r];
  });
}

function totalsOf(records, viewport) {
  const steps = counted(records);
  const sum = (key) => steps.reduce((n, r) => n + r[key], 0);
  const scrollPx = sum("scroll_px");
  return {
    steps: steps.length,
    clicks: sum("clicks"),
    keys: sum("keys"),
    scroll_px: scrollPx,
    scroll_screens: Math.round((scrollPx / viewport.height) * 10) / 10,
  };
}

function overBaseline(totals, baseline = {}) {
  return ["clicks", "keys", "scroll_screens"]
    .filter((metric) => baseline[metric] !== undefined && totals[metric] > baseline[metric])
    .map((metric) => ({ metric, baseline: baseline[metric], actual: totals[metric] }));
}

function budgetOf(budget = {}, totals) {
  const out = { baseline: budget.baseline || {}, over: overBaseline(totals, budget.baseline) };
  if (budget.target) out.target = budget.target;
  return out;
}

// A size changes with the theme when any experience shows different body backgrounds in dark and light.
function themeChanges(entries) {
  const result = {};
  for (const size of ["phone", "desktop"]) {
    const pairs = new Map();
    for (const e of entries.filter((x) => x.size === size)) {
      pairs.set(e.name, { ...pairs.get(e.name), [e.theme]: e.page.body_background });
    }
    const both = [...pairs.values()].filter((p) => p.dark !== undefined && p.light !== undefined);
    result[size] = both.length ? both.some((p) => p.dark !== p.light) : null;
  }
  return result;
}

// The count is null when no sweep ran.
function summarize(entries, sweep = null, { strict = false } = {}) {
  const result = { ok: true, drifted: 0, over_baseline: 0, known: 0, proposed_issues: 0, axe_violations: 0, errors: 0, dead_controls: null };
  if (sweep) result.dead_controls = sweep.controls.filter((c) => c.verdict !== VERDICTS.ok).length;
  for (const e of entries) {
    if (e.error) result.errors += 1;
    result.axe_violations += Array.isArray(e.axe) ? e.axe.length : 0;
    const drifted = e.expectations.filter((x) => x.state === "drifted").length;
    result.known += e.expectations.filter((x) => x.state === "known").length;
    if (e.status === "approved") {
      result.drifted += drifted;
      result.over_baseline += e.budget.over.length;
    } else {
      result.proposed_issues += drifted + e.budget.over.length;
    }
  }
  result.ok = result.drifted === 0 && result.over_baseline === 0 && result.errors === 0 && (!strict || (result.proposed_issues === 0 && result.axe_violations === 0));
  return result;
}

function buildLedger({ runId, started, base, driver, entries, sweep, strict = false }) {
  return {
    run_id: runId,
    started,
    base,
    driver,
    experiences: entries,
    theme_changes_page: themeChanges(entries),
    result: summarize(entries, sweep, { strict }),
  };
}

function writeLedger(runDir, ledger) {
  fs.writeFileSync(path.join(runDir, "ledger.json"), JSON.stringify(ledger, null, 2) + "\n");
}

module.exports = { COSTS, TAP_MIN_PX, SLOW_TTI_MS, VERDICTS, WALK_FLAGS, effectOf, verdictOf, flagsFor, judge, counted, totalsOf, budgetOf, summarize, buildLedger, writeLedger };
