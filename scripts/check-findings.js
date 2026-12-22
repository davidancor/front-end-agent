// Check inventory coverage before ranking, then validate the ranked findings and exact decision bindings.
const path = require("path");
const { checkBeforeRanking, checkFindings } = require("./lib/contracts");

const USAGE = "usage: node check-findings.js <findings.json> | --before-ranking <run-dir>";

const [first, second, ...extra] = process.argv.slice(2);
let outcome = { ok: false, count: 0, problems: [USAGE] };
if (first === "--before-ranking" && second && !extra.length) outcome = checkBeforeRanking(path.resolve(second));
else if (first && first !== "--before-ranking" && !second) outcome = checkFindings(path.resolve(first));
console.log(JSON.stringify(outcome));
process.exitCode = outcome.ok ? 0 : 2;
