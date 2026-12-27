// The files a review hands to the cro plugin: findings.json, stage-data.json, and handoff.json.
// The schemas in schemas/ hold the shapes. This file holds the numbers and the rules a schema cannot state.
// Nothing here opens a browser. Problems come back as strings that name the file and the field.
const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("node:util");
const { schemaProblems, readJson, loadExperiencesCatalog } = require("./load");
const { loadContractIndex, traceProblems } = require("./interface-contract");
const { walkExerciseProblems, hasMatchingBlockedDefectFinding } = require("./ledger");

// A count under SMALL_SAMPLE gets the note SMALL_SAMPLE_NOTE. A schema cannot import a number, so no schema holds it.
const SMALL_SAMPLE = 30;
const SMALL_SAMPLE_NOTE = "small sample";

const EVIDENCE_TAIL = "must contain at least 1 valid item(s)";
const EVIDENCE_WORDS = "needs one line of kind measured, or one line whose what names a screenshot file";

const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const result = (problems, count = 0) => ({ ok: problems.length === 0, count, problems });
const prefixed = (label, problems) => problems.map((p) => `${label}: ${p}`);

// Findings

const findingsOf = (data) => (Array.isArray(data) ? data : isObject(data) && Array.isArray(data.findings) ? data.findings : null);

// Ajv names a finding by its place in the list, as in "/3/body". A reader needs its code.
function labelled(problem, list) {
  const at = problem.match(/^\/(\d+)\/?(.*)$/);
  if (!at) return problem;
  const code = list[at[1]] && list[at[1]].code;
  return `finding ${at[1]}${typeof code === "string" ? ` (${code})` : ""}: ${at[2].replace(EVIDENCE_TAIL, EVIDENCE_WORDS)}`;
}

function duplicateCodes(list) {
  const seen = new Set();
  const twice = new Set();
  list.forEach((f) => (seen.has(f.code) ? twice : seen).add(f.code));
  return [...twice].map((code) => `code ${code} is used by more than one finding`);
}

function findingsProblems(data) {
  const list = findingsOf(data);
  const found = schemaProblems("findings", list || data).map((p) => labelled(p, list || []));
  return found.length || !list ? found : duplicateCodes(list);
}

// Stage data

// Every count the file holds: the observations of each stage, and the event counts of context.observed.
function countsIn(data) {
  const counts = [];
  for (const [name, funnel] of Object.entries(data.funnels)) {
    funnel.stages.forEach((stage, s) => stage.observations.forEach((o, i) => counts.push({ where: `/funnels/${name}/stages/${s}/observations/${i}`, count: o.count, note: o.note })));
  }
  const observed = data.context && data.context.observed;
  for (const [key, value] of Object.entries(observed || {})) {
    if (Number.isInteger(value)) counts.push({ where: `/context/observed/${key}`, count: value, note: observed.note });
  }
  return counts;
}

function smallSampleProblems(data) {
  const says = (note) => typeof note === "string" && note.toLowerCase().includes(SMALL_SAMPLE_NOTE);
  return countsIn(data)
    .filter(({ count, note }) => count < SMALL_SAMPLE && !says(note))
    .map(({ where, count }) => `${where} counts ${count}, under ${SMALL_SAMPLE}, so its note must say "${SMALL_SAMPLE_NOTE}"`);
}

const APP_UNITS = new Map([
  ["file:oaf-tenant-api", "workspaces"],
  ["file:c1v-project-records", "projects"],
]);
const DAY_MS = 86400000;

// The caller selects a trusted app export. The file holds one aggregate per funnel and transition.
function readCohortEvidence(file) {
  const { data } = readJson(file);
  return Array.isArray(data) ? { raw: path.basename(file), records: data } : undefined;
}

function appCohort(funnel, { app, evidence }) {
  return app || evidence || funnel?.stages?.some((stage) => stage.observations?.some((o) => APP_UNITS.has(o.source)));
}

function dateMs(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ms = Date.parse(date);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? ms : NaN;
}

function sameDates(a, b) {
  return isObject(a) && isObject(b) && Object.keys(a).length === 2 && Object.keys(b).length === 2 &&
    a.start === b.start && a.end === b.end && dateMs(a.start) <= dateMs(a.end);
}

function cohortProblem(name, funnel, drop, evidence) {
  const { from, to, value } = drop;
  const starts = funnel.stages.filter((s) => s.id === from);
  const ends = funnel.stages.filter((s) => s.id === to);
  if (starts.length !== 1 || ends.length !== 1 || funnel.stages.indexOf(ends[0]) !== funnel.stages.indexOf(starts[0]) + 1) {
    return "Expected consecutive, unique cohort stages.";
  }
  if (funnel.drop_off.filter((d) => d.from === from && d.to === to).length !== 1) return "Expected one drop-off claim for these stages.";
  if (starts[0].observations?.length !== 1 || ends[0].observations?.length !== 1) return "Expected one observation at each cohort stage.";
  const [start] = starts[0].observations;
  const [end] = ends[0].observations;
  if (!APP_UNITS.has(start.source) || start.source !== end.source) return "Expected the same app records source at both stages.";
  if (start.unit !== APP_UNITS.get(start.source) || start.unit !== end.unit) return "Expected the same eligible entity unit at both stages.";
  if (!sameDates(start.period, end.period)) return "Expected identical, valid entry dates at both stages.";
  if (!evidence || !Array.isArray(evidence.records) || !evidence.raw || start.raw !== evidence.raw || end.raw !== evidence.raw) {
    return "Both observations must reference the trusted aggregate evidence file.";
  }
  const records = evidence.records.filter((r) => isObject(r) && r.funnel === name && r.from === from && r.to === to);
  if (records.length !== 1) return "Expected one aggregate evidence record for these stages.";
  const { funnel: _funnel, from: _from, to: _to, source, unit, period, follow_up_days, cutoff, entered, completed, method, ...extra } = records[0];
  if (Object.keys(extra).length || method !== "ordered-unique-eligible-subset") {
    return "Expected an aggregate attestation of an ordered unique subset of eligible entrants.";
  }
  if (source !== start.source || unit !== start.unit || !sameDates(period, start.period)) {
    return "Aggregate evidence must match the observation source, unit and entry dates.";
  }
  // Entry dates are inclusive UTC dates. The cutoff is exclusive at midnight UTC.
  if (!Number.isSafeInteger(follow_up_days) || follow_up_days < 1 ||
      !(dateMs(period.end) + (follow_up_days + 1) * DAY_MS <= dateMs(cutoff))) {
    return "The cutoff must allow the full follow-up for every entrant.";
  }
  if (!Number.isSafeInteger(entered) || !Number.isSafeInteger(completed) || entered <= 0 || completed < 0 ||
      completed > entered || start.count !== entered || end.count !== completed) {
    return "Aggregate evidence must match eligible counts and have a positive denominator.";
  }
  if (value !== (entered - completed) / entered) return "The claimed loss does not match the verified cohort counts.";
  return null;
}

function stageDataProblems(data, options = {}) {
  const found = schemaProblems("stage-data", data);
  if (found.length) return found;
  const problems = smallSampleProblems(data);
  for (const [name, funnel] of Object.entries(data.funnels)) {
    if (!appCohort(funnel, options)) continue;
    funnel.drop_off.forEach((drop, index) => {
      if (drop.value === null) return;
      const why = cohortProblem(name, funnel, drop, options.evidence);
      if (why) problems.push(`/funnels/${name}/drop_off/${index}: ${why}`);
    });
  }
  return problems;
}

// Decision sidecar shared by ranking, board rendering and handoff.
const ACTION_CHECKS = new Map([
  ["delete", ["loss", "retained"]],
  ["consolidate", ["equivalence", "retained"]],
  ["show conditionally", ["condition", "retained"]],
  ["relocate", ["destination", "destination_inventory", "placement", "retained"]],
  ["emphasize", ["attention"]],
  ["add", ["attention", "effort"]],
]);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const LOCAL_EVIDENCE_FILE_RE = /(?:^|[\s(:`"'=])([A-Za-z0-9._/-]+\.(?:png|jpe?g|webp|txt|md|json|html|har|log))(?=$|[\s),;:`"'\]])/gi;
const written = (value) => typeof value === "string" && value.trim().length > 0;
const stateKey = ({ name, size, theme, visit_id }) => JSON.stringify([name, size, theme, visit_id]);

function liveEvidenceHref(runDir, finding) {
  for (const ev of Array.isArray(finding?.evidence) ? finding.evidence : []) {
    if (!written(ev?.what)) continue;
    const text = ev.what.trim();
    const direct = evidenceLink(runDir, text);
    if (direct) return direct;
    for (const match of text.matchAll(LOCAL_EVIDENCE_FILE_RE)) {
      const candidate = match[1].replace(/^\.\//, "");
      const href = evidenceLink(runDir, candidate);
      if (href) return href;
    }
  }
  return null;
}

function inventoryItems(ledger, problems, runDir, inspections = [], findings = []) {
  const reviews = new Map();
  if (!Array.isArray(inspections)) problems.push("inspections must be an array");
  else for (const review of inspections) {
    if (!written(review?.id) || reviews.has(review.id) || !isObject(review.state) ||
        !written(review.observation) || typeof review.text !== "string" || !evidenceLink(runDir,review.file)) {
      problems.push("Each visual inspection needs a unique ID, state, observation, transcript and evidence file");
    } else reviews.set(review.id,review);
  }
  const items = new Map();
  const states = new Set();
  const walks = Array.isArray(ledger.experiences) ? ledger.experiences : [];
  if (!walks.length) problems.push("ledger has no review walks");
  for (const walk of walks) {
    const { name, size, theme, windows, error } = walk || {};
    const blockedWalk = walk?.coverage_type === "blocked_by_product_defect" && hasMatchingBlockedDefectFinding(walk, findings);
    if (error && !blockedWalk) problems.push(`walk ${name} ${size}/${theme} ended before it could verify coverage`);
    if (![name, size, theme].every(written)) {
      problems.push("ledger walk needs name, size, theme and required windows");
      continue;
    }
    if (!Array.isArray(windows) || !windows.length) {
      if (!blockedWalk) problems.push("ledger walk needs name, size, theme and required windows");
      continue;
    }
    for (const window of windows) {
      const { visit_id, inventory } = window || {};
      const key = stateKey({ name, size, theme, visit_id });
      if (!written(visit_id) || states.has(key)) problems.push(`invalid or duplicate visit ${key}`);
      states.add(key);
      if (!Array.isArray(inventory?.items) || !Array.isArray(inventory?.incomplete)) {
        problems.push(`visit ${key} needs inventory items and incomplete list`);
        continue;
      }
      inventory.incomplete.forEach((entry) => problems.push(`visit ${key} has incomplete inventory: ${entry}`));
      for (const item of inventory.items) {
        if (!item || !written(item.id) || !written(item.kind) || typeof item.text !== "string" || typeof item.name !== "string") {
          problems.push(`visit ${key} has an invalid inventory item`);
        } else if (items.has(item.id)) {
          problems.push(`duplicate inventory ID ${item.id}`);
        } else {
          let text = item.text;
          if (item.inspect) {
            const review = reviews.get(item.id);
            if (!review || stateKey(review.state) !== key) problems.push("Missing visual inspection for " + item.id);
            else text += " " + review.text;
            reviews.delete(item.id);
          }
          const words = text.match(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu) || [];
          items.set(item.id, { key, wordCount: words.length, covered: Array(Math.max(1, words.length)).fill(false) });
        }
      }
    }
  }
  if (reviews.size) problems.push("Unknown visual inspection target");
  return { items, states };
}

function coverTargets(targets, state, items, problems) {
  for (const target of targets) {
    const item = items.get(target?.id);
    if (!item || item.key !== state) {
      problems.push(`unknown target or mismatched state for ${target?.id}`);
      continue;
    }
    const range = target.words === undefined ? [0, item.covered.length] : target.words;
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger) ||
        range[0] < 0 || range[0] >= range[1] || range[1] > (target.words === undefined ? item.covered.length : item.wordCount)) {
      problems.push(`${target.id} has an invalid word range`);
      continue;
    }
    if (item.covered.slice(...range).includes(true)) problems.push(`${target.id} has overlapping decisions`);
    item.covered.fill(true, ...range);
  }
}

function evidenceLink(runDir, file) {
  if (!written(file) || !inside(runDir, file) || /[\\:?#]/.test(file)) return null;
  const candidate = path.resolve(runDir, file);
  try {
    const relative = path.relative(fs.realpathSync(runDir), fs.realpathSync(candidate));
    if (!inside(runDir, relative) || !isFile(candidate) || !fs.statSync(candidate).size) return null;
    return path.relative(runDir, candidate).split(path.sep).map(encodeURIComponent).join("/");
  } catch {
    return null;
  }
}

function proposalProof(decision, runDir, states, source, items) {
  const { action, state, targets, change, destination, evidence } = decision;
  const href = evidenceLink(runDir, evidence?.file);
  const missing = ["safeguards", ...ACTION_CHECKS.get(action)].filter((check) => !written(evidence?.checks?.[check]));
  const problems = [];
  if (!href || !written(evidence?.observation)) problems.push("missing local decision evidence or observation");
  const scope = { action, state, targets, change };
  if (action === "relocate") scope.destination = destination;
  if (!isDeepStrictEqual(evidence?.scope, scope)) problems.push("evidence scope does not match the exact action, state and targets");
  if (missing.length) problems.push(`missing evidence checks: ${missing.join(", ")}`);
  if (action === "relocate") {
    const destinationKey = isObject(destination) ? stateKey(destination) : null;
    const anchor = destination?.id;
    const onPage = anchor && items.get(anchor)?.key === destinationKey && !targets.some(t => t?.id === anchor);
    if (!states.has(destinationKey) || ((source === destinationKey || anchor !== undefined) && !onPage))
      problems.push("destination needs a different inspected visit or a distinct inspected anchor");
  }
  return { href, problems };
}

function isHistoricalReview(runDir, ledger) {
  const hasInventory = Array.isArray(ledger?.experiences) && ledger.experiences.some((walk) =>
    Array.isArray(walk?.windows) && walk.windows.some((window) => window && Object.hasOwn(window, "inventory")));
  return !hasInventory && !Object.hasOwn(ledger || {}, "review_id") && !fs.existsSync(path.join(runDir, "decisions.json"));
}

function decisionReview(runDir, ledger, findings, { beforeRanking = false } = {}) {
  const problems = [];
  const proposals = new Map();
  const file = path.join(runDir, "decisions.json");
  const historical = isHistoricalReview(runDir, ledger);
  if (historical) {
    if (beforeRanking) problems.push("Ranking requires a current review with inventory and decisions.");
    for (const finding of findings || []) {
      if (finding?.source === "live" && !liveEvidenceHref(runDir, finding)) {
        problems.push(`${finding.code} (source: live) needs at least one evidence entry referencing a nonempty local file in ${runDir}`);
      }
    }
    return { historical, problems, proposals };
  }

  if (!evidenceLink(runDir, "decisions.json")) {
    problems.push("decisions.json must be a nonempty file in the run folder");
    return { historical, problems, proposals };
  }
  const { data, problems: readProblems } = readJson(file);
  if (readProblems) return { historical, problems: readProblems, proposals };
  if (!written(ledger?.review_id) || !UUID.test(ledger.review_id) || data?.review_id !== ledger.review_id) {
    problems.push("decisions.json review_id must match the current ledger UUID");
  }
  if (!Array.isArray(data?.decisions)) {
    problems.push("decisions.json needs a decisions array");
    return { historical, problems, proposals };
  }

  const { items, states } = inventoryItems(ledger || {}, problems, runDir, data.inspections, findings || []);
  const ranked = new Map((findings || []).map((finding) => [finding.code, finding]));
  const additions = new Set();
  for (const [index, decision] of data.decisions.entries()) {
    const { action, state, reason, targets, change, confidence, code } = decision || {};
    const key = isObject(state) ? stateKey(state) : null;
    const keep = action === "keep";
    if ((!keep && !ACTION_CHECKS.has(action)) || !states.has(key) || !written(reason) ||
        !Array.isArray(targets) || (action === "add" ? targets.length !== 0 : targets.length === 0)) {
      problems.push(`decision ${index} needs a valid action, state, reason and targets`);
      continue;
    }
    coverTargets(targets, key, items, problems);
    if (keep) {
      if (code !== undefined || change !== undefined || confidence !== undefined) problems.push(`keep decision ${index} cannot propose a change`);
      continue;
    }
    if (!written(change) || /^none$/i.test(change.trim()) || !Number.isFinite(confidence) || confidence < 0 || confidence > 100) {
      problems.push(`decision ${index} needs an exact change and numeric confidence from 0 to 100`);
      continue;
    }
    if (action === "add") {
      const addition = JSON.stringify([key, change]);
      if (additions.has(addition)) problems.push(`decision ${index} duplicates an addition in this state`);
      additions.add(addition);
    }
    const proof = proposalProof(decision, runDir, states, key, items);
    if (beforeRanking) {
      problems.push(...prefixed(`decision ${index}`, proof.problems));
      continue;
    }
    if (!ranked.has(code) || proposals.has(code) || ranked.get(code).fix !== change) {
      problems.push(`decision ${index} must bind one finding code to its exact change`);
      continue;
    }
    proposals.set(code, { action, reason, state, change, confidence, href: proof.href, problems: proof.problems,
      eligible: confidence > 90 && !proof.problems.length });
  }
  for (const [id, item] of items) {
    const gap = item.covered.indexOf(false);
    if (gap !== -1) problems.push(`${id} is missing coverage at ${item.wordCount ? `word ${gap}` : "the item"}`);
  }
  for (const [code, finding] of ranked) {
    if (proposals.has(code)) continue;
    if (finding.source === "live") {
      const href = liveEvidenceHref(runDir, finding);
      if (!href) {
        problems.push(`${code} (source: live) needs at least one evidence entry referencing a nonempty local file in ${runDir}`);
      } else if (!/^none$/i.test(finding.fix.trim())) {
        proposals.set(code, {
          action: "live",
          reason: finding.problem,
          state: null,
          change: finding.fix,
          confidence: 100,
          href,
          problems: [],
          eligible: true,
        });
      }
      continue;
    }
    if (!/^none$/i.test(finding.fix.trim())) problems.push(`${code} needs exactly one decision for its exact change`);
  }
  if (problems.length) for (const proposal of proposals.values()) proposal.eligible = false;
  return { historical, problems, proposals };
}

function readDecisionReview(runDir, findings, options) {
  const file = path.join(runDir, "ledger.json");
  if (!fs.existsSync(file) && !options?.beforeRanking && !fs.existsSync(path.join(runDir, "decisions.json"))) {
    const problems = [];
    for (const finding of findings || []) {
      if (finding?.source === "live" && !liveEvidenceHref(runDir, finding)) {
        problems.push(`${finding.code} (source: live) needs at least one evidence entry referencing a nonempty local file in ${runDir}`);
      }
    }
    return { historical: true, problems, proposals: new Map() };
  }
  const { data, problems } = readJson(file);
  return problems ? { problems, proposals: new Map() } : decisionReview(runDir, data, findings, options);
}

function checkBeforeRanking(runDir) {
  return result(readDecisionReview(runDir, null, { beforeRanking: true }).problems);
}

// Findings file

function checkFindings(file) {
  const { data, problems } = readJson(file);
  if (problems) return result(problems);
  const list = findingsOf(data);
  const schema = findingsProblems(data);
  const problemsInReview = schema.length ? [] : readDecisionReview(path.dirname(file), list).problems;
  return result([...schema, ...problemsInReview], list ? list.length : 0);
}

// Handoff

// A name such as ..notes.json is inside. Only a ".." part leaves the folder.
function inside(dir, relative) {
  const from = path.relative(dir, path.resolve(dir, relative));
  return !path.isAbsolute(relative) && from !== ".." && !from.startsWith(`..${path.sep}`);
}

const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const sameFolder = (a, b) => fs.realpathSync(a) === fs.realpathSync(b);

// The run files the handoff names, as [field, relative path].
function runFilesOf(handoff) {
  const ledgers = Array.isArray(handoff.ledgers) ? handoff.ledgers.map((p, i) => [`ledgers/${i}`, p]) : [];
  return [["stage_data", handoff.stage_data], ["windows", handoff.windows], ["findings", handoff.findings], ...ledgers].filter(([, p]) => typeof p === "string");
}

function missingFiles(handoff, runDir) {
  return runFilesOf(handoff)
    .filter(([, p]) => inside(runDir, p) && !isFile(path.resolve(runDir, p)))
    .map(([field, p]) => `${field} names ${p}, which is not a file in ${runDir}`);
}

function missingAbsolute(handoff) {
  return ["brand_pack", "funnel_file"]
    .filter((field) => typeof handoff[field] === "string" && path.isAbsolute(handoff[field]) && !fs.existsSync(handoff[field]))
    .map((field) => `${field} names ${handoff[field]}, which does not exist`);
}

// One file the handoff names, as { data }. It is null when the file is missing, outside run_dir, or not JSON. missingFiles reports the first two.
function runJson(handoff, runDir, field, problems) {
  const relative = handoff[field];
  if (typeof relative !== "string" || !inside(runDir, relative) || !isFile(path.resolve(runDir, relative))) return null;
  const read = readJson(path.resolve(runDir, relative));
  if (read.problems) problems.push(...prefixed(field, read.problems));
  return read.problems ? null : { data: read.data };
}

function pickedProblems(handoff, list) {
  if (!list || !Array.isArray(handoff.picked)) return [];
  const codes = new Set(list.map((f) => f && f.code));
  return handoff.picked.filter((code) => !codes.has(code)).map((code) => `picked ${code} is not the code of a finding in ${handoff.findings}`);
}

const isRivalLedger = (rel) => typeof rel === "string" && /^rivals[/\\]/.test(rel.replace(/^\.\//, ""));

function resolveDeclaredPath(raw, baseDirs) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const p = raw.trim();
  if (path.isAbsolute(p)) return isFile(p) ? p : null;
  for (const base of baseDirs) {
    if (!base) continue;
    const candidate = path.resolve(base, p);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

// The stage data and the findings are read as the cro plugin reads them, so a file that fails its schema fails the handoff.
function contentProblems(handoff, runDir, options) {
  const problems = [];
  const stageData = runJson(handoff, runDir, "stage_data", problems);
  if (stageData) problems.push(...prefixed("stage_data", stageDataProblems(stageData.data, options)));
  const findings = runJson(handoff, runDir, "findings", problems);
  const invalidFindings = findings ? findingsProblems(findings.data) : [];
  problems.push(...prefixed("findings", invalidFindings));
  const list = findings && findingsOf(findings.data);
  problems.push(...pickedProblems(handoff, list));

  let stageObj = null;
  let stageWalkStems = [];
  let stageSurface = null;
  let catalog = null;
  let funnelDir = null;
  if (typeof handoff.funnel_file === "string" && path.isAbsolute(handoff.funnel_file) && isFile(handoff.funnel_file)) {
    funnelDir = path.dirname(handoff.funnel_file);
    const funnelRead = readJson(handoff.funnel_file);
    if (!funnelRead.problems && isObject(funnelRead.data)) {
      stageSurface = typeof funnelRead.data.surface === "string" ? funnelRead.data.surface : null;
      if (Array.isArray(funnelRead.data.stages)) {
        stageObj = funnelRead.data.stages.find((s) => isObject(s) && s.id === handoff.stage) || null;
        if (Array.isArray(stageObj?.experiences)) stageWalkStems = stageObj.experiences;
      }
    }
    catalog = loadExperiencesCatalog(handoff.funnel_file);
  }

  const ourLedgers = [];
  const ledgerCache = new Map();
  for (const rel of Array.isArray(handoff.ledgers) ? handoff.ledgers : []) {
    if (typeof rel !== "string" || isRivalLedger(rel) || !inside(runDir, rel)) continue;
    const full = path.resolve(runDir, rel);
    if (!isFile(full)) continue;
    const read = readJson(full);
    ledgerCache.set(rel, read);
    if (read.problems) problems.push(...prefixed(rel, read.problems));
    else if (isObject(read.data)) ourLedgers.push(read.data);
  }

  const handoffContracts = Array.isArray(handoff.interface_contracts) ? [...handoff.interface_contracts] : [];
  const handoffPack = typeof handoff.verification_pack === "string" ? handoff.verification_pack : null;
  const declaredContracts = [];
  const declaredPacks = [];
  const collectDeclared = (obj) => {
    if (!isObject(obj)) return;
    if (typeof obj.interface_contract === "string" && obj.interface_contract.trim()) declaredContracts.push(obj.interface_contract.trim());
    if (typeof obj.contract_file === "string" && obj.contract_file.trim()) declaredContracts.push(obj.contract_file.trim());
    if (typeof obj.verification_pack === "string" && obj.verification_pack.trim()) declaredPacks.push(obj.verification_pack.trim());
  };
  collectDeclared(stageObj);
  for (const stem of stageWalkStems) {
    collectDeclared(catalog?.byStem?.get(stem)?.experience?.trace);
  }
  for (const ledger of ourLedgers) {
    for (const entry of Array.isArray(ledger.experiences) ? ledger.experiences : []) {
      if (!isObject(entry) || (entry.site && entry.site !== "ours")) continue;
      collectDeclared(entry.trace);
      const diskRec = (typeof entry.name === "string" && (catalog?.byName?.get(entry.name) || catalog?.byStem?.get(entry.name))) || null;
      collectDeclared(diskRec?.experience?.trace);
    }
  }

  const baseDirs = [runDir, funnelDir, funnelDir ? path.resolve(funnelDir, "..") : null, funnelDir ? path.resolve(funnelDir, "../..") : null].filter(Boolean);
  const contractFiles = [...handoffContracts];
  let packFile = handoffPack;
  const seenContracts = new Set(contractFiles.map((f) => path.resolve(f)));
  for (const raw of declaredContracts) {
    const resolved = resolveDeclaredPath(raw, baseDirs);
    if (resolved) {
      const key = path.resolve(resolved);
      if (!seenContracts.has(key)) {
        seenContracts.add(key);
        contractFiles.push(resolved);
      }
    } else if (handoffContracts.length === 0) {
      const key = path.resolve(raw);
      if (!seenContracts.has(key)) {
        seenContracts.add(key);
        contractFiles.push(raw);
      }
    }
  }
  for (const raw of declaredPacks) {
    const resolved = resolveDeclaredPath(raw, baseDirs);
    if (resolved) {
      if (!packFile) packFile = resolved;
    } else if (!packFile) {
      packFile = raw;
    }
  }

  const contractIndex = (contractFiles.length || packFile) ? loadContractIndex(contractFiles, packFile) : null;
  if (contractIndex?.problems?.length) problems.push(...contractIndex.problems);

  problems.push(...walkExerciseProblems({
    ledgers: ourLedgers,
    catalog,
    stageWalkStems,
    stageSurface,
    app: Boolean(options?.app),
    findings: list || [],
    contractIndex,
  }));

  if (list && !invalidFindings.length) {
    const review = readDecisionReview(runDir, list);
    problems.push(...review.problems);
    const first = Array.isArray(handoff.ledgers) ? handoff.ledgers[0] : null;
    if (first !== "ledger.json" && written(first) && evidenceLink(runDir, first)) {
      const named = ledgerCache.get(first) || readJson(path.resolve(runDir, first));
      if (named.problems && !ledgerCache.has(first)) problems.push(...named.problems);
      if (!named.problems && !isHistoricalReview(runDir, named.data)) problems.push("The current review must name ledger.json as its first ledger.");
    }
    if (!review.historical && !evidenceLink(runDir, "ledger.json")) problems.push("ledger.json must be in the run folder.");
    if (!review.historical && first !== "ledger.json") problems.push("The current review must name ledger.json as its first ledger.");
    for (const code of Array.isArray(handoff.picked) ? handoff.picked : []) {
      if (!list.some((finding) => finding.code === code)) continue;
      const proposal = review.proposals.get(code);
      if (review.historical) problems.push(`picked ${code}: Historical evidence cannot authorize changes`);
      else if (!proposal?.eligible) problems.push(`picked ${code}: Pending review${proposal?.problems.length ? ` (${proposal.problems.join("; ")})` : ""}`);
    }
    if (contractIndex) {
      problems.push(...traceProblems({ findings: list, contractIndex }));
    }
  }
  return { problems, count: list ? list.length : 0 };
}

function checkHandoff(file, { app, cohortFile } = {}) {
  const { data, problems } = readJson(file);
  if (problems) return result(problems);
  const found = schemaProblems("handoff", data);
  if (!isObject(data)) return result(found);
  const runDir = typeof data.run_dir === "string" && path.isAbsolute(data.run_dir) ? data.run_dir : null;
  if (!runDir) return result(found);
  if (!fs.existsSync(runDir) || !fs.statSync(runDir).isDirectory()) return result([...found, `run_dir ${runDir} is not a folder`]);
  if (!sameFolder(runDir, path.dirname(file))) found.push(`run_dir is ${runDir}, but this file is in ${path.dirname(path.resolve(file))}`);
  const content = contentProblems(data, runDir, {
    app: app || Boolean(cohortFile),
    evidence: cohortFile ? readCohortEvidence(cohortFile) : undefined,
  });
  return result([...found, ...missingFiles(data, runDir), ...missingAbsolute(data), ...content.problems], content.count);
}

module.exports = {
  SMALL_SAMPLE, SMALL_SAMPLE_NOTE, findingsProblems, stageDataProblems, checkFindings, checkHandoff,
  readCohortEvidence, appCohort, cohortProblem, decisionReview, isHistoricalReview, checkBeforeRanking,
};
