// Drives a page the way a visitor does and writes a ledger of clicks, keystrokes, scroll, and screenshots.
// node experience.js <funnel.json | experience.json | folder> --base <url> --out <dir> [more flags in lib/cli.js]
// Stdout is one JSON line: run_dir, result, driver.
// Exit 0: nothing drifted and nothing is over baseline in an approved file. Exit 1: one of those is.
// Exit 2: an invalid file, or any walk or sweep that failed. A failed walk ends only itself, and the ledger is still written.
// --sweep taps every link and button of the one page the experiences walk and writes sweep.json beside ledger.json.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { parseArgs } = require("./lib/cli");
const { loadInput } = require("./lib/load");
const { withDriver } = require("./lib/driver");
const { shouldBlock, makeBlocker } = require("./lib/browser");
const { runWalk } = require("./lib/walk");
const { refuseSignedInSweep, runSweep, sweepUrl, writeSweep } = require("./lib/sweep");
const { buildLedger, writeLedger } = require("./lib/ledger");

function makeRunId(now) {
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `${stamp}-${crypto.randomBytes(2).toString("hex")}`;
}

// A failed sweep leaves the walks and the ledger alone. The run still exits 2.
async function sweepAfterWalks({ browser, opts, url, block }) {
  if (!opts.sweep) return {};
  try {
    return { sweep: await runSweep({ browser, url, ...opts.sweep, block, auth: opts.auth }) };
  } catch (e) {
    return { sweepError: e };
  }
}

function surfaceOf(input, loaded) {
  if (loaded.surface !== undefined) return loaded.surface;
  const target = path.resolve(input);
  try {
    if (fs.statSync(target).isFile()) {
      const data = JSON.parse(fs.readFileSync(target, "utf8"));
      if (Array.isArray(data.stages)) return data.surface || null;
    }
  } catch {
    return null;
  }
  return null;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.sweep) refuseSignedInSweep(opts.auth);
  const loaded = loadInput(opts.input, { stage: opts.stage });
  const { experiences, problems } = loaded;
  if (problems.length) throw new Error(problems.join("\n"));
  const surface = surfaceOf(opts.input, loaded);
  const strict = Boolean(opts.strict || surface === "app");
  const url = opts.sweep ? sweepUrl(experiences, opts.base) : null;

  const started = new Date();
  const runId = makeRunId(started);
  const runDir = path.resolve(opts.out, runId);
  fs.mkdirSync(runDir, { recursive: true });

  const block = makeBlocker(shouldBlock(opts.base, opts.blockMode));
  const { entries, sweep, sweepError, driver } = await withDriver({ repo: opts.repo, driver: opts.driver, auth: opts.auth }, async (browser, { adapter, info }) => {
    const walked = [];
    for (const { experience } of experiences) {
      for (const size of opts.sizes) {
        for (const theme of opts.themes) {
          const entry = await runWalk({ browser, exp: experience, size, theme, base: opts.base, runDir, block, auth: opts.auth });
          if (entry.error) console.error(`${entry.name} ${size.name}-${theme}: failed at step ${entry.error.step}: ${entry.error.message}`);
          walked.push(entry);
        }
      }
    }
    const swept = await sweepAfterWalks({ browser, opts, url, block });
    return { entries: walked, ...swept, driver: { ...info, launches: adapter.launches } };
  });

  const ledger = buildLedger({ runId, started: started.toISOString(), base: opts.base, driver, entries, sweep, strict });
  ledger.review_id = crypto.randomUUID();
  for (const [walkIndex, walk] of ledger.experiences.entries()) {
    for (const [windowIndex, visit] of walk.windows.entries()) {
      for (const item of visit.inventory.items) item.id = [walkIndex + 1, windowIndex + 1, item.id].join(".");
    }
  }
  writeLedger(runDir, ledger);
  if (sweep) writeSweep(runDir, sweep);
  if (sweepError) console.error(`sweep failed: ${sweepError.message || sweepError}`);
  console.log(JSON.stringify({ run_dir: runDir, result: ledger.result, driver }));
  process.exitCode = ledger.result.errors || sweepError ? 2 : ledger.result.ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 2;
});
