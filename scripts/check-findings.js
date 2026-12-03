// node check-findings.js <run-dir>/findings.json
// Checks the list against schemas/findings.schema.json and that no code is used twice. Run it before the board is drawn.
// Stdout is one JSON line: ok, count (findings in the file), problems. Exit 0 when valid, 2 when not.
const path = require("path");
const { checkFindings } = require("./lib/contracts");

const USAGE = "usage: node check-findings.js <findings.json>";

const args = process.argv.slice(2);
const outcome = args.length === 1 ? checkFindings(path.resolve(args[0])) : { ok: false, count: 0, problems: [USAGE] };
console.log(JSON.stringify(outcome));
process.exitCode = outcome.ok ? 0 : 2;
