// The counting rules, the flag table, the expectation states, the budgets, and the ledger itself.
// Costs read the state of the target before the step acts. The steps table calls them.
const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("node:util");

const DEFECT_TAGS = new Set([
  "missing_ui_entry",
  "hidden_control",
  "misrouted_action",
  "unexplained_block",
  "cross_surface_mismatch",
  "slow_route_tti",
  "tenant_hygiene_leak",
]);
const MUTATING_STEP_KINDS = new Set(["click", "type", "select"]);
const ACTION_STEP_KINDS = new Set(["click", "type", "clear", "select", "press", "cases"]);
const PASSIVE_STEP_KINDS = new Set(["setup", "wait", "scroll", "shot", "reload"]);
const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const nonEmptyStrings = (arr) => (Array.isArray(arr) ? arr.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()) : []);

const COSTS = {
  click: () => ({ clicks: 1, keys: 0 }),
  type: (step, facts) => ({ clicks: facts.focused ? 0 : 1, keys: step.text.length }),
  clear: (step, facts) => ({ clicks: facts.focused ? 0 : 1, keys: facts.value_length }),
  press: () => ({ clicks: 0, keys: 1 }),
  select: () => ({ clicks: 2, keys: 0 }),
  scroll: () => ({ clicks: 0, keys: 0 }),
};

const TAP_MIN_PX = { phone: 44, desktop: 24 };
const TAP_SPACING_MIN_PX = 8;
const SLOW_TTI_MS = 3000;
const TEXT_INPUT_TYPES = ["text", "email", "tel"];
const LEAKED_SPEC_TOKEN_RE = /\b(?:API\.\d{2,4}|UC-?\d{2,4}|(?:FR|NFR)-\d{3,5}|(?:DE|TB|CL)\.\d{1,4})\b/g;
const LEAKED_REPO_PATH_RE = new RegExp(
  `(?:^|[\\s("'\`])(${["", "(?:Users|home)", "[A-Za-z0-9._-]+", "[A-Za-z0-9._/-]+"].join("\\/")}|\\/private\\/tmp\\/[A-Za-z0-9._/-]+|\\b(?:services\\/(?:tenant-api|agent-job|publishing-adapter)|app\\/\\(client\\)|components\\/[a-z0-9-]+\\/[a-z0-9-]+\\.tsx)\\b)`,
  "g",
);

function findLeakedEngineeringTokens(text, pathname = "") {
  if (typeof text !== "string" || !text) return [];
  const hits = [];
  const seen = new Set();
  for (const m of text.matchAll(LEAKED_SPEC_TOKEN_RE)) {
    if (!seen.has(m[0])) {
      seen.add(m[0]);
      hits.push({ kind: "spec_token", token: m[0] });
    }
  }
  if (!/^\/fleet(?:\/|$)/.test(String(pathname || ""))) {
    for (const m of text.matchAll(LEAKED_REPO_PATH_RE)) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        hits.push({ kind: "repo_path", token: m[1] });
      }
    }
  }
  return hits;
}

function ergonomicsProblemsForEntry(entry) {
  if (!isObject(entry)) return [];
  const name = typeof entry.name === "string" && entry.name ? entry.name : "unnamed";
  const variant = entry.size && entry.theme ? ` (${entry.size}/${entry.theme})` : "";
  const label = `walk ${name}${variant}`;
  const pg = isObject(entry.page) ? entry.page : {};
  const erg = isObject(pg.ergonomics) ? pg.ergonomics : {};
  const problems = [];

  const dead = Array.isArray(erg.dead_controls) ? erg.dead_controls : [];
  if (dead.length > 0) {
    const sample = dead.slice(0, 3).map((d) => `${d.tag}${d.text ? ` "${d.text}"` : ""} (${d.reason})`).join(", ");
    problems.push(`${label}: found ${dead.length} dead control(s): ${sample}`);
  }

  if (entry.theme === "dark" && Array.isArray(pg.low_contrast) && pg.low_contrast.length > 0) {
    const sample = pg.low_contrast.slice(0, 3).map((c) => `"${c.text}" (${c.contrast}:1)`).join(", ");
    problems.push(`${label}: dark-mode WCAG contrast failed on ${pg.low_contrast.length} text element(s): ${sample}`);
  }

  const primarySquint = pg.blur && isObject(pg.blur.primary_cta) ? pg.blur.primary_cta : null;
  if (primarySquint && primarySquint.dominant === false) {
    problems.push(`${label}: 8px blur squint primary-CTA dominance failed for "${primarySquint.text || primarySquint.target}" (contrast ${primarySquint.contrast}:1, score ${primarySquint.score})`);
  }

  if (entry.size === "phone") {
    const undersized = Array.isArray(erg.undersized_taps) ? erg.undersized_taps : [];
    if (undersized.length > 0) {
      const sample = undersized.slice(0, 3).map((t) => `${t.tag}${t.text ? ` "${t.text}"` : ""} (${t.width}x${t.height}px)`).join(", ");
      problems.push(`${label}: 44x44px tap target invariant failed on ${undersized.length} control(s): ${sample}`);
    }
    const crowded = Array.isArray(erg.crowded_taps) ? erg.crowded_taps : [];
    if (crowded.length > 0) {
      const sample = crowded.slice(0, 3).map((p) => `"${p.first}" vs "${p.second}" (${p.gap_px}px)`).join(", ");
      problems.push(`${label}: ${TAP_SPACING_MIN_PX}px tap target spacing failed on ${crowded.length} pair(s): ${sample}`);
    }
  }

  const pathname = typeof entry.path === "string" ? entry.path : "";
  const domLeaks = Array.isArray(erg.leaked_tokens) ? erg.leaked_tokens : [];
  const windowTexts = (Array.isArray(entry.windows) ? entry.windows : [])
    .map((w) => {
      const inv = Array.isArray(w?.inventory?.items) ? w.inventory.items.map((i) => i?.text || "").join(" ") : "";
      return `${w?.text || ""}\n${inv}`;
    })
    .join("\n");
  const windowLeaks = findLeakedEngineeringTokens(windowTexts, pathname);
  const allLeakTokens = [...new Set([...domLeaks.map((l) => l.token), ...windowLeaks.map((l) => l.token)].filter(Boolean))];
  if (allLeakTokens.length > 0) {
    problems.push(`${label}: leaked internal engineering token(s) or repo path(s) on client screen: ${allLeakTokens.slice(0, 5).join(", ")}`);
  }

  const clutter = Array.isArray(erg.cognitive_clutter) ? erg.cognitive_clutter : [];
  if (clutter.length > 0) {
    problems.push(`${label}: cognitive clutter check failed (${clutter.map((c) => `${c.kind}:${c.count}`).join(", ")})`);
  }

  return problems;
}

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
  if (!Array.isArray(records)) return [];
  return records.flatMap((r) => {
    if (!isObject(r) || r.skipped || (r.do === "setup" && r.verified_preparation === true)) return [];
    if (r.do === "setup") return counted(Array.isArray(r.steps) ? r.steps : []);
    return r.do === "cases"
      ? (Array.isArray(r.walks) ? counted(r.walks.flatMap((w) => (Array.isArray(w?.steps) ? w.steps : []))) : [r])
      : [r];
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
  const result = { ok: true, drifted: 0, over_baseline: 0, known: 0, proposed_issues: 0, axe_violations: 0, ergonomics_violations: 0, errors: 0, dead_controls: null };
  if (sweep) result.dead_controls = sweep.controls.filter((c) => c.verdict !== VERDICTS.ok).length;
  for (const e of entries) {
    if (e.error) result.errors += 1;
    result.axe_violations += Array.isArray(e.axe) ? e.axe.length : 0;
    result.ergonomics_violations += ergonomicsProblemsForEntry(e).length;
    const exps = Array.isArray(e.expectations) ? e.expectations : [];
    const overLen = Array.isArray(e.budget?.over) ? e.budget.over.length : 0;
    const drifted = exps.filter((x) => x.state === "drifted").length;
    result.known += exps.filter((x) => x.state === "known").length;
    if (e.status === "approved") {
      result.drifted += drifted;
      result.over_baseline += overLen;
    } else {
      result.proposed_issues += drifted + overLen;
    }
  }
  const sweepDead = result.dead_controls !== null && result.dead_controls > 0;
  result.ok = result.drifted === 0 && result.over_baseline === 0 && result.errors === 0 && (!strict || (result.proposed_issues === 0 && result.axe_violations === 0 && !sweepDead && result.ergonomics_violations === 0));
  return result;
}

function hasMatchingBlockedDefectFinding(walk, findings = []) {
  if (!Array.isArray(findings) || !findings.length) return false;
  const walkUcs = nonEmptyStrings(walk?.trace?.use_case_ids);
  const walkTrs = nonEmptyStrings(walk?.trace?.tr_ids);
  const walkOps = nonEmptyStrings(walk?.trace?.operation_ids);
  return findings.some((f) => {
    if (!isObject(f)) return false;
    if (!Number.isInteger(f.severity) || f.severity < 3) return false;
    if (typeof f.defect_tag !== "string" || !DEFECT_TAGS.has(f.defect_tag)) return false;
    const fUcs = new Set(nonEmptyStrings(f.use_case_ids));
    const fTrs = new Set(nonEmptyStrings(f.tr_ids));
    if (walkUcs.length > 0 || walkTrs.length > 0) {
      const ucOverlap = walkUcs.some((id) => fUcs.has(id));
      const trOverlap = walkTrs.some((id) => fTrs.has(id));
      if (!ucOverlap && !trOverlap) return false;
      if (walkUcs.length > 0 && fUcs.size > 0 && !ucOverlap) return false;
      if (walkTrs.length > 0 && fTrs.size > 0 && !trOverlap) return false;
      return true;
    }
    if (walkOps.length > 0 && typeof f.operation_id === "string") {
      return walkOps.includes(f.operation_id);
    }
    return true;
  });
}

function expectStatesFor(step, expStatesByStep) {
  const states = [];
  if (isObject(step.expectation) && typeof step.expectation.state === "string") {
    states.push(step.expectation.state);
  }
  if (typeof step.id === "string" && expStatesByStep.has(step.id)) {
    for (const st of expStatesByStep.get(step.id)) states.push(st);
  }
  return states;
}

function collectRawSteps(steps, out = []) {
  if (!Array.isArray(steps)) return out;
  for (const step of steps) {
    if (!isObject(step)) continue;
    out.push(step);
    if (Array.isArray(step.steps)) collectRawSteps(step.steps, out);
    if (Array.isArray(step.walks)) {
      for (const w of step.walks) {
        if (isObject(w) && Array.isArray(w.steps)) collectRawSteps(w.steps, out);
      }
    }
  }
  return out;
}

function extractSelectorTokens(selector, tokens) {
  if (typeof selector !== "string" || !selector.trim()) return;
  for (const m of selector.matchAll(/\[\s*data-testid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\]\s]+))\s*\]/g)) {
    const val = (m[1] || m[2] || m[3] || "").trim();
    if (val) tokens.add(val);
  }
  for (const m of selector.matchAll(/#([A-Za-z][A-Za-z0-9_-]*)/g)) {
    if (m[1]) tokens.add(m[1]);
  }
}

function addLabelTokens(label, testIdsByLabel, tokens) {
  if (typeof label !== "string" || !label.trim() || !testIdsByLabel) return;
  const trimmed = label.trim();
  for (const key of [trimmed, trimmed.toLowerCase()]) {
    const mapped = testIdsByLabel.get(key);
    if (mapped) {
      for (const tid of mapped) tokens.add(tid);
    }
  }
}

function setsIntersect(a, b) {
  if (!a || !b || !a.size || !b.size) return false;
  for (const item of a) {
    if (b.has(item)) return true;
  }
  return false;
}

function stepTokensFor(step, { isPassingExpect, readMap, expReadsByStep, diskStepById, entryOutcomes, verificationOutcomes, testIdsByLabel }) {
  const tokens = new Set();
  if (isObject(step.on)) {
    extractSelectorTokens(step.on.css, tokens);
    addLabelTokens(step.on.label, testIdsByLabel, tokens);
    addLabelTokens(step.on.name, testIdsByLabel, tokens);
  }
  if (isPassingExpect) {
    const readKeys = new Set();
    if (typeof step.read === "string" && step.read) readKeys.add(step.read);
    if (typeof step.expectation?.read === "string" && step.expectation.read) readKeys.add(step.expectation.read);
    if (typeof step.id === "string" && expReadsByStep.has(step.id)) {
      for (const rk of expReadsByStep.get(step.id)) readKeys.add(rk);
    }
    const diskStep = typeof step.id === "string" ? diskStepById.get(step.id) : null;
    if (typeof diskStep?.read === "string" && diskStep.read) readKeys.add(diskStep.read);
    for (const rk of readKeys) {
      const spec = readMap[rk];
      if (!isObject(spec)) continue;
      extractSelectorTokens(spec.css, tokens);
      addLabelTokens(spec.name, testIdsByLabel, tokens);
    }
  }
  if (typeof step.id === "string" && step.id) {
    const matchedEntryOutcomes = entryOutcomes.filter((o) => isObject(o) && o.step === step.id);
    const anyFailed = matchedEntryOutcomes.some((o) => o.ok === false);
    if (!anyFailed) {
      for (const o of matchedEntryOutcomes) {
        if (!isObject(o.fields)) continue;
        for (const fieldVal of Object.values(o.fields)) {
          if (isObject(fieldVal)) extractSelectorTokens(fieldVal.css, tokens);
        }
      }
      const allowVerificationOutcomes = !entryOutcomes.length || matchedEntryOutcomes.length > 0;
      if (allowVerificationOutcomes) {
        for (const o of verificationOutcomes) {
          if (!isObject(o) || o.step !== step.id || !isObject(o.fields)) continue;
          for (const fieldVal of Object.values(o.fields)) {
            if (isObject(fieldVal)) extractSelectorTokens(fieldVal.css, tokens);
          }
        }
      }
    }
  }
  return tokens;
}

function walkExerciseProblems({ ledgers = [], catalog = null, stageWalkStems = [], stageSurface = null, app = false, findings = [], contractIndex = null } = {}) {
  const problems = [];
  const ourEntries = [];
  for (const ledger of Array.isArray(ledgers) ? ledgers : []) {
    if (!isObject(ledger) || !Array.isArray(ledger.experiences)) continue;
    for (const entry of ledger.experiences) {
      if (isObject(entry) && (!entry.site || entry.site === "ours")) {
        ourEntries.push(entry);
      }
    }
  }

  const diskRecFor = (entry) => (typeof entry?.name === "string" && (catalog?.byName?.get(entry.name) || catalog?.byStem?.get(entry.name))) || null;

  for (const stem of Array.isArray(stageWalkStems) ? stageWalkStems : []) {
    if (typeof stem !== "string" || !stem.trim()) continue;
    if (catalog?.invalidStems?.has(stem)) {
      problems.push(...catalog.invalidStems.get(stem));
    }
    const diskRec = catalog?.byStem?.get(stem) || null;
    const requiresWalk = Boolean(
      app ||
      stageSurface === "app" ||
      stem.endsWith("-populated") ||
      diskRec?.experience?.name?.endsWith("-populated") ||
      diskRec?.experience?.trace?.state === "populated" ||
      diskRec?.experience?.trace
    );
    if (requiresWalk) {
      const present = ourEntries.some((entry) => entry.name === stem || (diskRec && entry.name === diskRec.experience.name));
      if (!present) {
        problems.push(`stage experience "${stem}" is missing from handoff ledgers`);
      }
    }
  }

  if (app || stageSurface === "app") {
    const entriesForSummarize = ourEntries.map((entry) => {
      const diskExp = diskRecFor(entry)?.experience || null;
      const trace = diskExp?.trace || entry.trace || null;
      const coverageType = diskExp?.coverage_type || entry.coverage_type || null;
      const authorizedBlocker = coverageType === "blocked_by_product_defect" && hasMatchingBlockedDefectFinding({ ...entry, trace }, findings);
      if (authorizedBlocker && entry.error) {
        const { error: _ignored, ...rest } = entry;
        return rest;
      }
      return entry;
    });
    const recordedSweepDead = (Array.isArray(ledgers) ? ledgers : []).reduce((sum, l) => {
      const n = l?.result?.dead_controls;
      return sum + (Number.isInteger(n) && n > 0 ? n : 0);
    }, 0);
    const summary = summarize(entriesForSummarize, null, { strict: true });
    if (!summary.ok || recordedSweepDead > 0) {
      const counts = [];
      if (summary.errors > 0) counts.push(`errors: ${summary.errors}`);
      if (summary.drifted > 0) counts.push(`drifted: ${summary.drifted}`);
      if (summary.over_baseline > 0) counts.push(`over_baseline: ${summary.over_baseline}`);
      if (summary.proposed_issues > 0) counts.push(`proposed_issues: ${summary.proposed_issues}`);
      if (summary.axe_violations > 0) counts.push(`axe_violations: ${summary.axe_violations}`);
      if (recordedSweepDead > 0) counts.push(`dead_controls: ${recordedSweepDead}`);
      if (summary.ergonomics_violations > 0) counts.push(`ergonomics_violations: ${summary.ergonomics_violations}`);
      problems.push(`strict app ledger check failed (${counts.join(", ")})`);
    }
    for (const entry of entriesForSummarize) {
      problems.push(...ergonomicsProblemsForEntry(entry));
    }
  }

  const writeOps = contractIndex?.writeOps || new Set();

  for (const entry of ourEntries) {
    const name = typeof entry.name === "string" && entry.name ? entry.name : "unnamed";
    const variant = entry.size && entry.theme ? ` (${entry.size}/${entry.theme})` : "";
    const label = `walk ${name}${variant}`;
    const diskRec = diskRecFor(entry);
    const diskExp = diskRec?.experience || null;

    if (diskExp) {
      if (diskExp.trace && (!entry.trace || !isDeepStrictEqual(entry.trace, diskExp.trace))) {
        problems.push(`${label}: ledger.json stripped or altered trace from disk experience "${diskRec.stem}"`);
      }
      if (diskExp.coverage_type && entry.coverage_type !== diskExp.coverage_type) {
        problems.push(`${label}: ledger.json stripped or altered coverage_type from disk experience "${diskRec.stem}"`);
      }
    }

    const trace = diskExp?.trace || entry.trace || null;
    const readMap = {
      ...(isObject(diskExp?.read) ? diskExp.read : {}),
      ...(isObject(entry.read) ? entry.read : {}),
    };
    const coverageType = diskExp?.coverage_type || entry.coverage_type || null;
    const verification = diskExp?.verification || null;

    const rawStepIssues = new Set();
    for (const rawStep of [...collectRawSteps(entry.steps), ...collectRawSteps(diskExp?.steps)]) {
      const hasOps = Array.isArray(rawStep.operation_ids) && rawStep.operation_ids.length > 0;
      const hasUcs = Array.isArray(rawStep.use_case_ids) && rawStep.use_case_ids.length > 0;
      if (PASSIVE_STEP_KINDS.has(rawStep.do) && (hasOps || hasUcs)) {
        rawStepIssues.add(`${label}: passive ${rawStep.do} step "${rawStep.id || "?"}" cannot carry operation_ids or use_case_ids`);
      }
      if (Array.isArray(rawStep.operation_ids) && rawStep.operation_ids.length > 1) {
        rawStepIssues.add(`${label}: step "${rawStep.id || "?"}" cannot declare more than 1 operation_id`);
      }
      if (Array.isArray(rawStep.use_case_ids) && rawStep.use_case_ids.length > 1) {
        rawStepIssues.add(`${label}: step "${rawStep.id || "?"}" cannot declare more than 1 use_case_id`);
      }
    }
    for (const issue of rawStepIssues) problems.push(issue);

    let completedSteps = counted(Array.isArray(entry.steps) ? entry.steps : []);
    if (typeof entry.error?.step === "string" && entry.error.step) {
      const errIdx = completedSteps.findIndex((s) => s.id === entry.error.step);
      if (errIdx !== -1) completedSteps = completedSteps.slice(0, errIdx);
    }

    const expStatesByStep = new Map();
    const expReadsByStep = new Map();
    for (const ex of Array.isArray(entry.expectations) ? entry.expectations : []) {
      if (!isObject(ex) || typeof ex.step !== "string") continue;
      if (typeof ex.state === "string") {
        const list = expStatesByStep.get(ex.step) || [];
        list.push(ex.state);
        expStatesByStep.set(ex.step, list);
      }
      if (typeof ex.read === "string" && ex.read) {
        const list = expReadsByStep.get(ex.step) || [];
        list.push(ex.read);
        expReadsByStep.set(ex.step, list);
      }
    }

    const isPopulated = Boolean(
      (typeof entry.name === "string" && entry.name.endsWith("-populated")) ||
      (typeof diskRec?.stem === "string" && diskRec.stem.endsWith("-populated")) ||
      trace?.state === "populated"
    );
    const claimedOps = nonEmptyStrings(trace?.operation_ids);
    const claimedUcs = nonEmptyStrings(trace?.use_case_ids);
    const claimedWriteOps = claimedOps.filter((op) => writeOps.has(op));
    const persistedOutcomes = [
      ...(Array.isArray(verification?.outcomes) ? verification.outcomes : []),
      ...(Array.isArray(entry.outcomes) ? entry.outcomes : []),
    ].filter((o) => isObject(o) && o.kind === "persisted");
    const consentStepId = verification?.first_visit?.step || entry.first_visit?.step || null;

    if (coverageType === "render_only") {
      if (claimedWriteOps.length > 0) {
        problems.push(`${label}: render_only walk cannot claim write operation(s) ${claimedWriteOps.join(", ")}`);
      }
      if (persistedOutcomes.length > 0) {
        problems.push(`${label}: render_only walk cannot declare persisted outcomes`);
      }
    } else if (coverageType === "blocked_by_product_defect") {
      if (hasMatchingBlockedDefectFinding({ ...entry, trace }, findings)) {
        continue;
      }
      problems.push(`${label}: blocked_by_product_defect walk requires a severity 3 or 4 finding with a valid defect_tag linked to its use_case_ids or tr_ids`);
    } else if (isPopulated || coverageType === "task_complete" || claimedWriteOps.length > 0) {
      const firstMutIdx = completedSteps.findIndex((s) => MUTATING_STEP_KINDS.has(s.do) && (!consentStepId || s.id !== consentStepId));
      if (firstMutIdx === -1) {
        problems.push(`${label}: executed zero click, type, or select actions`);
      } else {
        const reloadIdx = completedSteps.findIndex((s, idx) => idx > firstMutIdx && s.do === "reload");
        if (claimedWriteOps.length > 0) {
          const kindLabel = `write walk (${claimedWriteOps.join(", ")})`;
          if (reloadIdx === -1) {
            problems.push(`${label}: ${kindLabel} requires a reload step after its mutating action`);
          } else {
            const postReloadExpects = completedSteps.slice(reloadIdx + 1).filter((s) => s.do === "expect");
            if (!postReloadExpects.length) {
              problems.push(`${label}: ${kindLabel} requires an expect step after reload`);
            }
          }
        } else if (coverageType === "task_complete") {
          const anchorIdx = reloadIdx !== -1 ? reloadIdx : firstMutIdx;
          const postExpects = completedSteps.slice(anchorIdx + 1).filter((s) => s.do === "expect");
          if (!postExpects.length) {
            problems.push(`${label}: task_complete walk requires a post-action expect step`);
          }
        }
        if (claimedWriteOps.length > 0 || coverageType === "task_complete") {
          const postActionExpects = completedSteps.slice(firstMutIdx + 1).filter((s) => s.do === "expect");
          for (const step of postActionExpects) {
            const states = expectStatesFor(step, expStatesByStep);
            if (!states.length) {
              problems.push(`${label}: post-action expect step "${step.id || "?"}" has no recorded passing outcome`);
            } else if (states.some((st) => st !== "pass")) {
              const bad = states.find((st) => st !== "pass");
              problems.push(`${label}: post-action expect step "${step.id || "?"}" did not pass (state: ${bad})`);
            }
          }
        }
      }
    }

    if (!claimedOps.length && !claimedUcs.length) continue;

    const diskStepById = new Map();
    for (const ds of collectRawSteps(diskExp?.steps)) {
      if (typeof ds.id === "string" && ds.id) diskStepById.set(ds.id, ds);
    }
    const entryOutcomes = Array.isArray(entry.outcomes) ? entry.outcomes : [];
    const verificationOutcomes = Array.isArray(verification?.outcomes) ? verification.outcomes : [];

    const annotatedCompleted = [];
    const eligibleSteps = [];
    for (const step of completedSteps) {
      if (consentStepId && step.id === consentStepId) continue;
      if (PASSIVE_STEP_KINDS.has(step.do)) continue;
      const isAction = ACTION_STEP_KINDS.has(step.do);
      const isPassingExpect = step.do === "expect" && (() => {
        const states = expectStatesFor(step, expStatesByStep);
        return states.length > 0 && states.every((st) => st === "pass");
      })();
      const tokens = stepTokensFor(step, {
        isPassingExpect,
        readMap,
        expReadsByStep,
        diskStepById,
        entryOutcomes,
        verificationOutcomes,
        testIdsByLabel: contractIndex?.testIdsByLabel,
      });
      const rec = { step, tokens, isMutating: MUTATING_STEP_KINDS.has(step.do) };
      annotatedCompleted.push(rec);
      if (isAction || isPassingExpect) eligibleSteps.push(rec);
    }

    for (const opId of claimedOps) {
      const explicitHooks = contractIndex?.hooksByOp?.get(opId);
      const contractHooks = contractIndex?.contractHooksByOp?.get(opId);
      const boundHooks = explicitHooks?.size ? explicitHooks : (contractHooks?.size ? contractHooks : null);
      const isWrite = writeOps.has(opId);
      if (boundHooks) {
        for (const { step, tokens } of annotatedCompleted) {
          if (Array.isArray(step.operation_ids) && step.operation_ids.includes(opId) && !setsIntersect(tokens, boundHooks)) {
            problems.push(`${label}: step "${step.id || "?"}" cannot override contract-bound operation_id "${opId}"`);
          }
        }
        const matched = eligibleSteps.some(({ tokens, isMutating }) => (!isWrite || isMutating) && setsIntersect(tokens, boundHooks));
        if (!matched) {
          problems.push(`${label}: trace operation_id "${opId}" was not exercised by any ${isWrite ? "mutating action" : "step"} touching ${[...boundHooks].join(", ")}`);
        }
      } else {
        const matched = eligibleSteps.some(({ step, isMutating }) =>
          (!isWrite || isMutating) &&
          Array.isArray(step.operation_ids) &&
          step.operation_ids.length === 1 &&
          step.operation_ids[0] === opId
        );
        if (!matched) {
          problems.push(`${label}: unbound trace operation_id "${opId}" was not exercised by any ${isWrite ? "mutating step" : "step"} carrying operation_ids: ["${opId}"]`);
        }
      }
    }

    for (const ucId of claimedUcs) {
      const ucBinding = contractIndex?.bindingsByUc?.get(ucId);
      const boundUcHooks = ucBinding?.hooks?.size ? ucBinding.hooks : null;
      const ucRequiresWrite = Boolean(ucBinding?.ops?.size > 0 && [...ucBinding.ops].every((op) => writeOps.has(op)));
      if (boundUcHooks) {
        for (const { step, tokens } of annotatedCompleted) {
          if (Array.isArray(step.use_case_ids) && step.use_case_ids.includes(ucId) && !setsIntersect(tokens, boundUcHooks)) {
            problems.push(`${label}: step "${step.id || "?"}" cannot override contract-bound use_case_id "${ucId}"`);
          }
        }
        const matched = eligibleSteps.some(({ tokens, isMutating }) => (!ucRequiresWrite || isMutating) && setsIntersect(tokens, boundUcHooks));
        if (!matched) {
          problems.push(`${label}: trace use_case_id "${ucId}" was not exercised by any step touching ${[...boundUcHooks].join(", ")}`);
        }
      } else {
        const matched = eligibleSteps.some(({ step }) =>
          Array.isArray(step.use_case_ids) &&
          step.use_case_ids.length === 1 &&
          step.use_case_ids[0] === ucId
        );
        if (!matched) {
          problems.push(`${label}: unbound trace use_case_id "${ucId}" was not exercised by any step carrying use_case_ids: ["${ucId}"]`);
        }
      }
    }
  }

  return problems;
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

module.exports = {
  COSTS, TAP_MIN_PX, TAP_SPACING_MIN_PX, SLOW_TTI_MS, VERDICTS, WALK_FLAGS, DEFECT_TAGS, MUTATING_STEP_KINDS,
  effectOf, verdictOf, flagsFor, judge, counted, totalsOf, budgetOf, summarize, buildLedger, writeLedger,
  hasMatchingBlockedDefectFinding, walkExerciseProblems, findLeakedEngineeringTokens, ergonomicsProblemsForEntry,
};
