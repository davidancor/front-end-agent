// Lists every page of a Next.js App Router repo, the links between them, and the places worth walking. Reads source only.
// node route-map.js <repo> --out <dir> [--funnels <saved funnels dir>]
// Writes <dir>/route-map.json. Stdout is one JSON line: { out, pages, edges, unresolved, checks }, with a count per check.
// site-map.js crawls what a visitor can open without signing in. This lists the pages behind the sign-in too.
// `via` says how sure a link is: "link" is written on a control, "data" is a { name, href } a component may draw,
// "redirect" and "push" are moves the code makes. A "*" in a target is a part known only at run time.
// A page's `redirects_to` lists every address its code can pass a person on to. A shared helper lists all of its own.
// Exit 0: the map was written. Exit 2: bad arguments, or no app folder to read.
const fs = require("fs");
const path = require("path");
const { readSource } = require("./lib/route-source");
const { buildRouteMap } = require("./lib/route-graph");
const { readJson, schemaProblems, validExperienceStems } = require("./lib/load");

const USAGE = "usage: node route-map.js <repo> --out <dir> [--funnels <saved funnels dir>]";

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) positional.push(argv[i]);
    else if (!["--out", "--funnels"].includes(argv[i])) throw new Error(`unknown flag ${argv[i]}\n${USAGE}`);
    else if (argv[i + 1] === undefined) throw new Error(`${argv[i]} needs a value`);
    else flags[argv[i].slice(2)] = path.resolve(argv[++i]);
  }
  if (positional.length !== 1 || !flags.out) throw new Error(USAGE);
  return { repo: fs.realpathSync(positional[0]), ...flags };
}

// The folder also holds customer.json, doors.json and sources.json. Only a file with stages is a funnel.
function readFunnels(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((name) => {
    const { data, problems } = readJson(path.join(dir, name));
    if (problems) throw new Error(problems.join("\n"));
    if (!Array.isArray(data.stages)) return [];
    const bad = schemaProblems("funnel", data);
    if (bad.length) throw new Error(`${name}: ${bad.join("; ")}`);
    return [data];
  });
}

function main() {
  const { repo, out, funnels } = parseArgs(process.argv.slice(2));
  const map = buildRouteMap(
    readSource(repo),
    funnels ? readFunnels(funnels) : null,
    funnels ? validExperienceStems(funnels) : null
  );
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, "route-map.json");
  fs.writeFileSync(file, JSON.stringify(map, null, 2) + "\n");
  const checks = Object.fromEntries(Object.entries(map.checks).map(([name, list]) => [name, list.length]));
  console.log(JSON.stringify({ out: file, pages: map.pages.length, edges: map.edges.length, unresolved: map.unresolved.length, checks }));
}

try {
  main();
} catch (e) {
  console.error(e.message || e);
  process.exitCode = 2;
}
