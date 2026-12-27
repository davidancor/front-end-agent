// See USAGE for the command line. --cohort-evidence is an explicit trust decision by the caller.
// Checks the file against schemas/handoff.schema.json. Then checks that every run file it names sits inside run_dir and exists,
// that stage_data and findings pass their own schemas, and that each picked code has a current, eligible decision.
// Stdout is one JSON line: ok, count (findings in the findings file), problems. Exit 0 when valid, 2 when not.
const path = require("path");
const { parseArgs } = require("node:util");
const { checkHandoff } = require("./lib/contracts");

const USAGE = "usage: node check-handoff.js <handoff.json> [--app] [--cohort-evidence <trusted-file>]";

function readArgs() {
  try {
    return parseArgs({
      allowPositionals: true,
      options: { app: { type: "boolean" }, "cohort-evidence": { type: "string" } },
    });
  } catch (err) {
    return { positionals: [], values: {}, error: err && err.message ? err.message : String(err) };
  }
}

const { positionals, values, error } = readArgs();
const outcome = !error && positionals.length === 1
  ? checkHandoff(path.resolve(positionals[0]), { app: values.app, cohortFile: values["cohort-evidence"] })
  : { ok: false, count: 0, problems: error ? [USAGE, error] : [USAGE] };
console.log(JSON.stringify(outcome));
process.exitCode = outcome.ok ? 0 : 2;
