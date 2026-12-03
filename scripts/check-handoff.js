// node check-handoff.js <run-dir>/handoff.json
// Checks the file against schemas/handoff.schema.json. Then checks that every run file it names sits inside run_dir and exists,
// that stage_data and findings pass their own schemas, and that each picked code is the code of a finding.
// Stdout is one JSON line: ok, count (findings in the findings file), problems. Exit 0 when valid, 2 when not.
const path = require("path");
const { checkHandoff } = require("./lib/contracts");

const USAGE = "usage: node check-handoff.js <handoff.json>";

const args = process.argv.slice(2);
const outcome = args.length === 1 ? checkHandoff(path.resolve(args[0])) : { ok: false, count: 0, problems: [USAGE] };
console.log(JSON.stringify(outcome));
process.exitCode = outcome.ok ? 0 : 2;
