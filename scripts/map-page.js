// Builds the journey page from a run folder, or the funnel board when findings are given.
// See USAGE for the command line. --cohort-evidence is an explicit trust decision by the caller.
// Stdout is one JSON line: out, funnels, stages, findings, and a file URL if --open was supplied.
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { buildModel } = require("./lib/map-model");
const { renderPage } = require("./lib/map-render");
const { windowsModel } = require("./lib/map-windows");
const { BODIES } = require("./lib/journey-words");
const { readCohortEvidence, decisionReview, isHistoricalReview, findingsProblems } = require("./lib/contracts");

const USAGE = "usage: node map-page.js <run-dir> --funnels <dir> [--customer <file>] [--headline <text>] [--findings <file>] [--title <text>] [--app] [--cohort-evidence <trusted-file>] [--verification-pack <file>] [--open]";
const VALUE_FLAGS = ["funnels", "customer", "headline", "findings", "title", "cohort-evidence", "verification-pack"];
const CUSTOMER_LINES = 60;
const FINDING_FIELDS = ["body", "method"];

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) {
      positional.push(argv[i]);
      continue;
    }
    const name = argv[i].slice(2);
    if (name === "open" || name === "app") flags[name] = true;
    else if (VALUE_FLAGS.includes(name) && argv[i + 1] !== undefined) flags[name] = argv[++i];
    else throw new Error(`${argv[i]} is not a flag with a value\n${USAGE}`);
  }
  if (positional.length !== 1 || !flags.funnels) throw new Error(USAGE);
  return { runDir: path.resolve(positional[0]), ...flags };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${file}: cannot read as JSON: ${e.message}`);
  }
}

function readFunnels(dir) {
  if (!fs.existsSync(dir)) throw new Error(`${dir} does not exist`);
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
    .map((f) => readJson(path.join(dir, f)))
    .filter((data) => Array.isArray(data.stages));
}

function findingProblem(finding, index) {
  const lacking = FINDING_FIELDS.find((field) => typeof finding[field] !== "string" || !finding[field].trim());
  if (lacking) return `finding at index ${index} has no "${lacking}"`;
  if (!BODIES.includes(finding.body)) return `finding at index ${index} has body "${finding.body}", expected one of ${BODIES.join(", ")}`;
  return null;
}

function readFindings(file) {
  if (!file) return null;
  const data = readJson(file);
  const findings = Array.isArray(data) ? data : data.findings;
  if (!Array.isArray(findings)) throw new Error(`${file}: expected a list of findings`);
  const problems = findings.map(findingProblem).filter(Boolean);
  if (problems.length) throw new Error(problems.map((p) => `${file}: ${p}`).join("\n"));
  return findings;
}

// A .json customer file holds who, about, hurts, and source. Any other file is shown as one plain block.
function readCustomer(file) {
  if (!file) return null;
  if (file.endsWith(".json")) return readJson(file);
  return fs.readFileSync(file, "utf8").split("\n").slice(0, CUSTOMER_LINES).join("\n");
}

function resolvePackFile(runDir, flagValue) {
  if (flagValue) return path.resolve(flagValue);
  const handoffFile = path.join(runDir, "handoff.json");
  if (!fs.existsSync(handoffFile)) return null;
  try {
    const handoff = JSON.parse(fs.readFileSync(handoffFile, "utf8"));
    if (typeof handoff?.verification_pack !== "string" || !handoff.verification_pack.trim()) return null;
    const candidate = path.isAbsolute(handoff.verification_pack)
      ? handoff.verification_pack
      : path.resolve(runDir, handoff.verification_pack);
    return fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const ledgerFile = path.join(args.runDir, "ledger.json");
  if (!fs.existsSync(ledgerFile)) throw new Error(`${args.runDir} holds no ledger.json`);
  const dataFile = path.join(args.runDir, "stage-data.json");
  const findings = readFindings(args.findings);
  const funnels = readFunnels(path.resolve(args.funnels));
  const cohortFile = args["cohort-evidence"];
  const packFile = resolvePackFile(args.runDir, args["verification-pack"]);
  const ledger = readJson(ledgerFile);
  let decisions;
  if (findings && !isHistoricalReview(args.runDir, ledger)) {
    const schema = findingsProblems(findings);
    if (schema.length) throw new Error(schema.join("\n"));
    decisions = decisionReview(args.runDir, ledger, findings);
    if (decisions.problems.length) throw new Error(decisions.problems.join("\n"));
  }
  const model = buildModel({
    ledger,
    decisions,
    stageData: fs.existsSync(dataFile) ? readJson(dataFile) : null,
    funnels,
    findings: findings || [],
    app: args.app || Boolean(cohortFile),
    evidence: cohortFile ? readCohortEvidence(cohortFile) : undefined,
    runDir: args.runDir,
    packFile,
  });
  const windows = windowsModel({ ledger, findings: model.findings, runDir: args.runDir });
  const title = args.title || "The customer journey";
  const out = path.join(args.runDir, findings ? "board.html" : "journey.html");
  fs.writeFileSync(out, renderPage({ model, windows, title, customer: readCustomer(args.customer), headline: args.headline, withFindings: !!findings }));
  const result = { out, funnels: funnels.length, stages: funnels.reduce((n, f) => n + f.stages.length, 0), findings: findings ? findings.length : 0 };
  if (args.open) result.url = pathToFileURL(out).href;
  console.log(JSON.stringify(result));
}

try {
  main();
} catch (e) {
  console.error(e.message || e);
  process.exitCode = 2;
}
