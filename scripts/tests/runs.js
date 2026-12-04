// The runs the fixture test needs. Every run launches Chrome once, so the experiences are grouped:
// each driver launches three browsers, one for the files that must exit 0, one for the files that
// must exit 1, and one for the submit guard. bad-schema exits before any browser opens.
const fs = require("fs");
const path = require("path");
const H = require("./harness");
const { EXPECTATIONS } = require("./expectations");
const ST = require("./site-tokens-checks");
const { runSiteMap } = require("./site-map-checks");

const FILES = Object.keys(EXPECTATIONS);
const tmp = (work, prefix) => fs.mkdtempSync(path.join(work, prefix));
const BLOCK = ["--block-analytics", "on"];
const NARROW = ["--sizes", "phone", "--themes", "dark", ...BLOCK, "--driver", "playwright"];

async function runInput({ base, work }, driver, input, more = []) {
  const out = tmp(work, `${driver}-`);
  const run = await H.runExperience([input, "--base", base, "--out", out, "--driver", driver, ...BLOCK, ...more]);
  run.out = out;
  return run;
}

function groupFolder(work, driver, group) {
  const dir = tmp(work, `${driver}-${group}-in-`);
  FILES.filter((n) => EXPECTATIONS[n].group === group).forEach((n) => fs.copyFileSync(H.experience(n), path.join(dir, `${n}.json`)));
  return dir;
}

async function runDriver(env, driver) {
  const runs = {};
  for (const group of ["green", "red"]) runs[group] = await runInput(env, driver, groupFolder(env.work, driver, group));
  for (const name of FILES.filter((n) => EXPECTATIONS[n].code != null)) runs[name] = await runInput(env, driver, H.experience(name));
  runs.sweep = await runInput(env, driver, H.experience("controls"), ["--sweep", "--sizes", "phone", "--themes", "dark"]);
  return runs;
}

// One narrow walk on the fixture, for the checks that only need a ledger.
async function narrow({ base, work }, extra) {
  const out = tmp(work, "narrow-");
  return H.runExperience([H.experience("empty-weight"), "--base", base, "--out", out, "--sizes", "phone", "--themes", "dark", ...BLOCK, ...extra]);
}

async function runExtras(env) {
  const { base, work } = env;
  const extras = {};
  const funnelArgs = (file, ...more) => [file, "--base", base, ...NARROW, ...more];
  extras.funnel = await H.runExperience(funnelArgs(H.funnel("fixture"), "--out", tmp(work, "funnel-")));
  extras.shared = tmp(work, "shared-");
  extras.stage = await H.runExperience(funnelArgs(H.funnel("fixture"), "--stage", "enter", "--out", extras.shared));
  extras.proposedFunnel = await H.runExperience(funnelArgs(H.funnel("proposed"), "--out", extras.shared));
  extras.unknownStage = await H.runExperience(funnelArgs(H.funnel("fixture"), "--stage", "nope", "--out", tmp(work, "stage-")));
  extras.emptyStage = await H.runExperience(funnelArgs(H.funnel("proposed"), "--stage", "submit", "--out", tmp(work, "stage-")));
  extras.badStatus = await H.runExperience(funnelArgs(H.badFunnel("bad-status"), "--out", tmp(work, "status-")));

  const failing = tmp(work, "failing-in-");
  [["a", "empty-weight"], ["b", "missing-element"], ["c", "own-weight"]].forEach(([file, name]) => fs.copyFileSync(H.experience(name), path.join(failing, `${file}.json`)));
  extras.failing = await H.runExperience([failing, "--base", base, "--out", tmp(work, "failing-"), ...NARROW]);

  const twoPages = tmp(work, "pages-in-");
  ["empty-weight", "controls"].forEach((name) => fs.copyFileSync(H.experience(name), path.join(twoPages, `${name}.json`)));
  extras.twoPagesOut = tmp(work, "pages-");
  extras.sweepTwoPages = await H.runExperience([twoPages, "--base", base, "--out", extras.twoPagesOut, "--sweep", ...NARROW]);

  const repo = (deps, link) => {
    const dir = tmp(work, "repo-");
    H.writeRepo(dir, deps, link);
    return dir;
  };
  const broken = tmp(work, "repo-");
  H.writeBrokenLauncher(broken);
  extras.missing = await narrow(env, ["--repo", repo({ "puppeteer-core": "25.12.0" }, false)]);
  extras.broken = await narrow(env, ["--repo", broken]);
  extras.projectPuppeteer = await narrow(env, ["--repo", repo({ "puppeteer-core": "25.12.0" }, true)]);
  extras.projectPlaywright = await narrow(env, ["--repo", repo({ "playwright-core": "1.63.0" }, true)]);

  extras.shotPng = path.join(work, "shot.png");
  extras.shotPass = await H.runScript("shot.js", [base + "/", extras.shotPng, "--selector", "h1", "--regex", "Weight"]);
  extras.shotFail = await H.runScript("shot.js", [base + "/", path.join(work, "shot-fail.png"), "--selector", "h1", "--regex", "NOT ON THE PAGE"]);

  extras.gone = await H.runExperience([H.experience("gone"), "--base", base, "--out", tmp(work, "gone-"), ...NARROW]);
  extras.shotGone = await H.runScript("shot.js", [base + "/gone", path.join(work, "shot-gone.png"), "--selector", "h1", "--regex", "Gone"]);

  extras.siteTokens = await ST.runAll(env);

  extras.teardownDir = path.join(work, "teardown");
  const sitesFile = path.join(work, "sites.json");
  const sections = { hero: "h1", proof: "#not-on-the-page" };
  fs.writeFileSync(sitesFile, JSON.stringify({ sites: [{ name: "Fixture", url: base + "/", scope: "full", sections }, { name: "Fixture visual", url: base + "/", scope: "visual", sections }] }));
  extras.outline = await H.runScript("teardown.js", ["--outline", base + "/"]);
  extras.teardown = await H.runScript("teardown.js", [sitesFile, "--out", extras.teardownDir]);
  extras.siteMap = await runSiteMap(work);
  return extras;
}

module.exports = { FILES, runDriver, runExtras };
