// The files a review hands to the cro plugin: findings.json, stage-data.json, and handoff.json.
// The schemas in schemas/ hold the shapes. This file holds the numbers and the rules a schema cannot state.
// Nothing here opens a browser. Problems come back as strings that name the file and the field.
const fs = require("fs");
const path = require("path");
const { schemaProblems, readJson } = require("./load");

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

// Findings file

function checkFindings(file) {
  const { data, problems } = readJson(file);
  if (problems) return result(problems);
  const list = findingsOf(data);
  return result(findingsProblems(data), list ? list.length : 0);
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

// The stage data and the findings are read as the cro plugin reads them, so a file that fails its schema fails the handoff.
function contentProblems(handoff, runDir, options) {
  const problems = [];
  const stageData = runJson(handoff, runDir, "stage_data", problems);
  if (stageData) problems.push(...prefixed("stage_data", stageDataProblems(stageData.data, options)));
  const findings = runJson(handoff, runDir, "findings", problems);
  if (findings) problems.push(...prefixed("findings", findingsProblems(findings.data)));
  const list = findings && findingsOf(findings.data);
  problems.push(...pickedProblems(handoff, list));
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
  readCohortEvidence, appCohort, cohortProblem,
};
