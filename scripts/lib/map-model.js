// Joins the run folder, the funnel files, and the findings into the journeys the page shows.
// Effort is summed over the dark-theme walks. Every plain word comes from journey-words.js.
const fs = require("fs");
const path = require("path");
const W = require("./journey-words");
const { appCohort, cohortProblem } = require("./contracts");
const { readVerificationPack } = require("./interface-contract");

const INTERACTIVE_ACTIONS = new Set(["click", "type", "select"]);
const SLOW_TTI_MS = 3000;

const LAWS_OF_UX = [
  { key: "jakob", name: "Jakob's Law", focus: "Familiar placements and conventions" },
  { key: "fitts", name: "Fitts's Law", focus: "44px touch targets and target distance" },
  { key: "miller", name: "Miller's Law", focus: "Chunking numbers and scannable groups" },
  { key: "hick", name: "Hick's Law", focus: "Choice count and progressive disclosure" },
  { key: "postel", name: "Postel's Law", focus: "Accept flexible input formats cleanly" },
  { key: "peak-end", name: "Peak-End Rule", focus: "Most frustrating step and rewarding finish" },
  { key: "aesthetic-usability", name: "Aesthetic-Usability Effect", focus: "Measured walk cost over visual polish" },
  { key: "von-restorff", name: "Von Restorff Effect", focus: "Single dominant primary CTA under 8px blur" },
  { key: "tesler", name: "Tesler's Law", focus: "Pre-fill and carry complexity in the system" },
  { key: "doherty", name: "Doherty Threshold", focus: "Press feedback <100ms, busy at 400ms, progress >10s" },
];

function squintOf(ledger) {
  const seen = new Set();
  const items = [];
  for (const e of ledger.experiences || []) {
    const b = e.page && e.page.blur;
    if (!b || !b.shot) continue;
    const k = `${e.name}:${e.size}:${e.theme}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({
      walk: e.name,
      size: e.size,
      theme: e.theme,
      shot: b.shot,
      blur_px: b.blur_px || 8,
      loudest: b.loudest || null,
    });
  }
  return items;
}

function cognitiveOf(findings) {
  const bodies = { hands: 0, eyes: 0, brain: 0 };
  for (const f of findings) {
    if (f.body in bodies) bodies[f.body] += 1;
  }
  const laws = LAWS_OF_UX.map((law) => {
    const hits = findings
      .filter((f) => {
        const hay = `${f.method || ""} ${f.lens || ""} ${f.problem || ""}`.toLowerCase();
        if (law.key === "von-restorff") return hay.includes("blur") || hay.includes("von-restorff") || hay.includes("dominant");
        if (law.key === "doherty") return hay.includes("doherty") || hay.includes("spinner") || hay.includes("progress") || hay.includes("100ms") || hay.includes("400ms");
        return hay.includes(law.key);
      })
      .map((f) => f.code);
    return { ...law, codes: hits };
  });
  return { bodies, laws };
}

function methodsOf(runDir) {
  if (!runDir) return [];
  const dir = path.join(runDir, "methods");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({ name: f.replace(/\.md$/, ""), file: `methods/${f}`, text: fs.readFileSync(path.join(dir, f), "utf8").trim() }));
}

const MIN_BAR_PERCENT = 2;
const SIZES = ["phone", "desktop"];

const named = (ledger, name) => ledger.experiences.filter((e) => e.name === name);
const darkOf = (entries, size) => entries.filter((e) => e.size === size && e.theme === "dark");
const pick = (entries, size) => darkOf(entries, size)[0] || entries.find((e) => e.size === size) || null;

// The step records a walk counts: setup steps stay out, case walks are flattened in.
function walkSteps(entry) {
  return (entry.steps || []).flatMap((s) => {
    if (s.do === "setup" || s.skipped) return [];
    return s.do === "cases" ? (s.walks || []).flatMap((w) => w.steps || []) : [s];
  });
}

const walkTotals = (entry) => entry.totals;

// The visitor's own steps. The walks of a cases step probe the box and are no part of the journey.
function ownTotals(entry) {
  const steps = entry.steps.filter((s) => s.do !== "setup" && s.do !== "cases" && !s.skipped);
  const sum = (key) => steps.reduce((n, s) => n + s[key], 0);
  return { clicks: sum("clicks"), keys: sum("keys"), scroll_screens: W.round1(sum("scroll_px") / entry.viewport.height) };
}

function effortOf(entries, size, totalsOf) {
  const rows = darkOf(entries, size);
  if (!rows.length) return null;
  const sum = (key) => rows.reduce((n, e) => n + totalsOf(e)[key], 0);
  return { clicks: sum("clicks"), keys: sum("keys"), screens: W.round1(sum("scroll_screens")) };
}

const costLine = (entries, size, totalsOf = walkTotals) => {
  const effort = effortOf(entries, size, totalsOf);
  return effort ? W.effortSentence(effort, size) : null;
};

const failedOf = (entry) => entry.expectations.filter((x) => x.state !== "pass").map((x) => ({ text: W.todayText(x), code: x.open || "" }));

const uniqueProblems = (problems) => problems.filter((p, i) => problems.findIndex((other) => other.text === p.text && other.code === p.code) === i);

function shotsOf(entry) {
  const shots = [];
  for (const s of entry.steps) {
    if (s.skipped) continue;
    if (s.do === "cases") s.walks.filter((w) => w.screenshot).forEach((w) => shots.push({ src: w.screenshot, caption: W.caseCaption(s, w) }));
    else if (s.screenshot) shots.push({ src: s.screenshot, caption: W.caption(s, entry) });
  }
  return shots;
}

function walkView(name, entries) {
  const phone = pick(entries, "phone");
  const desktop = pick(entries, "desktop");
  const main = phone || desktop;
  const failed = [main, desktop].find((e) => e && e.error);
  return {
    name,
    goal: main.goal || name,
    cost: costLine(entries, main.size),
    size: main.size,
    shots: shotsOf(main),
    desktopShots: phone && desktop ? shotsOf(desktop) : [],
    rows: main.expectations.map((x) => ({ ok: x.state === "pass", should: W.shouldText(x), today: W.todayText(x), code: x.open || "" })),
    failure: failed ? { step: failed.error.step, message: failed.error.message, screenshot: failed.error.screenshot } : null,
  };
}

function dropAfter(name, data, stage, next, options) {
  if (!next) return null;
  const d = data && (data.drop_off || []).find((x) => x.from === stage.id && x.to === next.id);
  if (d && typeof d.value === "number") {
    const why = appCohort(data, options) && cohortProblem(name, data, d, options.evidence);
    return why ? { left: null, why } : { left: Math.round(d.value * 100), why: d.why || "" };
  }
  return { left: null, why: (d && d.why) || "There are no numbers for this." };
}

function observationsOf(data, stage) {
  const found = data && (data.stages || []).find((s) => s.id === stage.id);
  return ((found && found.observations) || []).map((o) => ({ count: o.count, unit: W.unitName(o.unit), period: W.periodText(o.period), source: o.source }));
}

function hurtsOf(entries, names) {
  const walks = names.map((n) => pick(entries.filter((e) => e.name === n), "phone") || pick(entries.filter((e) => e.name === n), "desktop")).filter(Boolean);
  const problems = walks.flatMap(failedOf);
  const flags = walks.flatMap((e) => W.flagSentences(walkSteps(e), e.viewport));
  return { problems: uniqueProblems(problems), flags: [...new Set(flags)] };
}

function traceText(item) {
  const parts = [];
  if (Array.isArray(item.story_ids) && item.story_ids.length) parts.push(item.story_ids.join(", "));
  if (Array.isArray(item.use_case_ids) && item.use_case_ids.length) parts.push(item.use_case_ids.join(", "));
  if (Array.isArray(item.tr_ids) && item.tr_ids.length) parts.push(item.tr_ids.join(", "));
  if (typeof item.operation_id === "string" && item.operation_id) parts.push(item.operation_id);
  if (typeof item.ui_hook === "string" && item.ui_hook) parts.push(`#${item.ui_hook}`);
  return parts.join(" · ");
}

function stageCard({ stage, index, funnel, data, ctx }) {
  const names = [...new Set(stage.experiences)];
  const entries = names.flatMap((n) => named(ctx.ledger, n));
  const observations = observationsOf(data, stage);
  const walked = entries.length > 0;
  const findings = ctx.findings.filter((f) => f.stage === stage.id && (f.funnel ? f.funnel === funnel.name : walked));
  return {
    n: index + 1,
    label: stage.label || stage.id,
    trace: traceText(stage),
    observations,
    walked,
    noWalks: stage.experiences.length === 0,
    phone: costLine(entries, "phone", ownTotals),
    desktop: costLine(entries, "desktop", ownTotals),
    ...hurtsOf(entries, names),
    findings: findings.map((f) => ({ code: f.code, problem: f.problem })),
    after: dropAfter(funnel.name, data, stage, funnel.stages[index + 1], ctx.cohort),
  };
}

function journeyOf({ funnel, number, funnels, ctx }) {
  const data = (ctx.stageData && ctx.stageData.funnels && ctx.stageData.funnels[funnel.name]) || null;
  const steps = funnel.stages.map((stage, index) => ({ story: W.storyOf(stage), ...stageCard({ stage, index, funnel, data, ctx }) }));
  const max = Math.max(1, ...steps.map((s) => (s.observations[0] ? s.observations[0].count : 0)));
  steps.forEach((s) => s.observations[0] && (s.observations[0].bar = Math.max(MIN_BAR_PERCENT, Math.round((100 * s.observations[0].count) / max))));
  const fed = funnel.feeds && funnels.find((f) => f.name === funnel.feeds.funnel);
  const names = [...new Set(funnel.stages.flatMap((s) => s.experiences))].filter((n) => named(ctx.ledger, n).length);
  return {
    number,
    title: funnel.title || funnel.name,
    goal: funnel.goal,
    main: funnel.main === true,
    leadsInto: funnel.feeds ? (fed && fed.title) || funnel.feeds.funnel : null,
    steps,
    walks: names.map((n) => walkView(n, named(ctx.ledger, n))),
  };
}

function approvalRows(ledger, status) {
  const walks = ledger.experiences.filter((e) => e.status === status);
  const names = [...new Set(walks.map((e) => e.name))];
  return names.map((name) => {
    const entries = walks.filter((e) => e.name === name);
    const main = pick(entries, "phone") || entries[0];
    const flagging = entries.flatMap((e) => {
      const problems = failedOf(e);
      if (e.error) problems.push({ text: e.error.message, code: "" });
      return problems;
    });
    return { goal: main.goal || name, flagging: uniqueProblems(flagging) };
  });
}

function technicalOf(ledger) {
  return ledger.experiences.map((e) => ({
    walk: `${e.name} ${e.size}-${e.theme}`,
    rows: e.expectations.map((x) => ({ step: x.step, matches: x.matches, today: x.today || "", value: x.value, state: x.state, code: x.open || "" })),
    error: e.error ? `${e.error.step}: ${e.error.message}` : "",
  }));
}

function effortSummaryOf(decisions) {
  if (!decisions || !decisions.proposals || !decisions.proposals.size) return [];
  return [...decisions.proposals.entries()].map(([code, p]) => ({
    code,
    action: p.action || "",
    change: p.change || "",
    reason: p.reason || "",
    confidence: p.confidence,
    eligible: Boolean(p.eligible),
  }));
}

function uniqueWalkGroups(experiences) {
  const groups = new Map();
  for (const e of experiences || []) {
    if (!e || typeof e.name !== "string") continue;
    if (!groups.has(e.name)) groups.set(e.name, []);
    groups.get(e.name).push(e);
  }
  return groups;
}

function walkCoverageType(entries) {
  const types = new Set(entries.map((e) => e.coverage_type).filter((v) => typeof v === "string" && v));
  if (types.has("blocked_by_product_defect")) return "blocked_by_product_defect";
  if (types.has("task_complete")) return "task_complete";
  if (types.has("render_only")) return "render_only";
  return "";
}

function isLoadingWalk(name, entries) {
  return name.endsWith("-loading") || entries.some((e) => e.trace?.state === "loading");
}

function isPopulatedWalk(name, entries) {
  return name.endsWith("-populated") || entries.some((e) => e.trace?.state === "populated");
}

function isSlowWalk(name, entries) {
  const loading = isLoadingWalk(name, entries);
  return entries.some((e) =>
    e.page?.slow_tti === true ||
    (!loading && e.page?.slow_tti !== false && typeof e.page?.tti_ms === "number" && e.page.tti_ms > SLOW_TTI_MS)
  );
}

function coverageOf({ ledger, findings, app, packFile }) {
  const experiences = Array.isArray(ledger?.experiences) ? ledger.experiences : [];
  const groups = uniqueWalkGroups(experiences);
  const hasSignal = Boolean(
    app ||
    packFile ||
    experiences.some((e) => e && (e.coverage_type || e.trace || e.page?.slow_tti === true)) ||
    [...groups.entries()].some(([name, entries]) => isSlowWalk(name, entries)) ||
    (findings || []).some((f) => f && (f.defect_tag || f.source))
  );
  if (!hasSignal) return null;

  let taskComplete = 0;
  let renderOnly = 0;
  let blockedByDefect = 0;
  let interactivePopulated = 0;
  let passivePopulated = 0;
  let slowRoutes = 0;
  const walkedUseCases = new Set();
  const taskCompleteUseCases = new Set();

  for (const [name, entries] of groups.entries()) {
    const covType = walkCoverageType(entries);
    const ucs = new Set();
    for (const e of entries) {
      for (const uc of Array.isArray(e.trace?.use_case_ids) ? e.trace.use_case_ids : []) {
        if (typeof uc === "string" && uc.trim()) {
          ucs.add(uc.trim());
          walkedUseCases.add(uc.trim());
        }
      }
    }
    if (covType === "task_complete") {
      taskComplete += 1;
      for (const uc of ucs) taskCompleteUseCases.add(uc);
    } else if (covType === "render_only") {
      renderOnly += 1;
    } else if (covType === "blocked_by_product_defect") {
      blockedByDefect += 1;
    }
    if (isPopulatedWalk(name, entries)) {
      const interactive = entries.some((e) => walkSteps(e).some((s) => INTERACTIVE_ACTIONS.has(s.do)));
      if (interactive) interactivePopulated += 1;
      else passivePopulated += 1;
    }
    if (isSlowWalk(name, entries)) slowRoutes += 1;
  }

  let packUseCaseCount = null;
  if (packFile) {
    const { pack } = readVerificationPack(packFile);
    if (pack && pack.use_case_ids.size > 0) packUseCaseCount = pack.use_case_ids.size;
  }

  return {
    taskComplete,
    taskCompleteUseCases: taskCompleteUseCases.size,
    renderOnly,
    blockedByDefect,
    totalUseCases: packUseCaseCount !== null ? packUseCaseCount : walkedUseCases.size,
    interactivePopulated,
    passivePopulated,
    slowRoutes,
  };
}

function isRequirementFailure(f) {
  if (typeof f.defect_tag === "string" && f.defect_tag.trim()) return true;
  const hasTrace = Boolean(
    (Array.isArray(f.story_ids) && f.story_ids.length) ||
    (Array.isArray(f.use_case_ids) && f.use_case_ids.length) ||
    (Array.isArray(f.tr_ids) && f.tr_ids.length) ||
    (typeof f.operation_id === "string" && f.operation_id.trim())
  );
  return typeof f.severity === "number" && f.severity >= 3 && hasTrace;
}

function buildModel({ ledger, stageData, funnels, findings, app, evidence, decisions, runDir, packFile }) {
  const ordered = [...funnels].sort((a, b) => Number(b.main === true) - Number(a.main === true));
  const ctx = { ledger, stageData, findings, cohort: { app, evidence } };
  const sources = Object.values((stageData && stageData.funnels) || {}).flatMap((f) => (f.stages || []).flatMap((s) => (s.observations || []).map((o) => o.source))).filter(Boolean);
  const labels = Object.fromEntries(ordered.flatMap((f) => f.stages.map((s) => [`${f.name}/${s.id}`, s.label || s.id])));
  const enrichedFindings = findings.map((f) => ({
    ...f,
    traceLabel: traceText(f),
    defectTag: typeof f.defect_tag === "string" ? f.defect_tag : "",
    source: typeof f.source === "string" && f.source.trim() ? f.source.trim() : "loopback",
    decision: decisions?.proposals.get(f.code),
    stageLabel: labels[`${f.funnel}/${f.stage}`] || labels[Object.keys(labels).find((k) => k.endsWith(`/${f.stage}`))] || f.stage,
  }));
  return {
    app: Boolean(app),
    run: { id: ledger.run_id, date: ledger.started.slice(0, 10), base: ledger.base, driver: ledger.driver, sizes: SIZES.filter((s) => ledger.experiences.some((e) => e.size === s)) },
    sources: W.sourceNames(sources),
    coverage: coverageOf({ ledger, findings, app, packFile }),
    squint: squintOf(ledger),
    cognitive: cognitiveOf(findings),
    effortSummary: effortSummaryOf(decisions),
    methods: methodsOf(runDir),
    journeys: ordered.map((funnel, i) => journeyOf({ funnel, number: i + 1, funnels: ordered, ctx })),
    historical: !decisions,
    requirementsFailures: enrichedFindings.filter(isRequirementFailure),
    findings: enrichedFindings,
    approving: approvalRows(ledger, "proposed"),
    saved: approvalRows(ledger, "approved"),
    technical: technicalOf(ledger),
  };
}

module.exports = { buildModel };
