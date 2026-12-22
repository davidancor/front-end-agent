// Helpers for run-fixture.js: a static server for the fixture site, a CLI runner, and temp folders.
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SCRIPTS = path.join(__dirname, "..");
const FIXTURE = path.join(__dirname, "fixture");
const RUN_TIMEOUT_MS = 600000;
// The suite runs multiple individually bounded browser processes. Give the outer process its own budget.
const SUITE_TIMEOUT_MS = 2 * RUN_TIMEOUT_MS;

function startServer() {
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (url === "/slow.js") {
      setTimeout(() => {
        res.statusCode = 200;
        res.setHeader("content-type", "text/javascript");
        res.setHeader("cache-control", "no-store");
        res.end(`(function () {
  var skeleton = document.getElementById("skeleton");
  if (skeleton) skeleton.hidden = true;
  var content = document.getElementById("content");
  if (content) content.hidden = false;
  var main = document.querySelector("main");
  if (main && !document.getElementById("late-banner")) {
    var banner = document.createElement("div");
    banner.id = "late-banner";
    banner.style.height = "80px";
    main.insertBefore(banner, main.firstChild);
  }
})();
`);
      }, 1500);
      return;
    }
    if (url === "/gone") {
      res.statusCode = 404;
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res.end("<!doctype html><title>Gone</title><h1>Gone</h1>");
    }
    const file = path.join(FIXTURE, "site", url === "/" ? "index.html" : url);
    if (!file.startsWith(path.join(FIXTURE, "site")) || !fs.existsSync(file)) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}

function runScript(script, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env } });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), script === "tests/run-fixture.js" ? SUITE_TIMEOUT_MS : RUN_TIMEOUT_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

// Runs experience.js and attaches the parsed stdout line and the ledger when the run wrote them.
// A broken stdout contract lands in run.problem so the check can report it.
async function runExperience(args) {
  const run = await runScript("experience.js", args);
  const lines = run.stdout.trim().split("\n").filter(Boolean);
  if (!lines.length && run.code !== 0 && run.code !== 1) return run;
  if (lines.length !== 1) {
    run.problem = `stdout holds ${lines.length} lines, expected one JSON line`;
    return run;
  }
  run.line = JSON.parse(lines[0]);
  run.ledger = JSON.parse(fs.readFileSync(path.join(run.line.run_dir, "ledger.json"), "utf8"));
  return run;
}

// Counts profile folders the scripts leave in a temp folder (the current one by default).
function countProfiles(dir = os.tmpdir()) {
  return fs.readdirSync(dir).filter((f) => f.startsWith("front-end-")).length;
}

// A private temp root inside the system temp folder (a snap Chromium can still reach it). Every child
// process and in-process helper that follows gets TMPDIR, TMP and TEMP pointing at it, so their
// front-end-* profiles land here and no other user's or run's folders are counted.
function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fe-tmp-"));
  for (const key of ["TMPDIR", "TMP", "TEMP"]) process.env[key] = root;
  return root;
}

function makeWorkDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fe-fixture-"));
}

function writeRepo(dir, deps, linkModules) {
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fake-repo", devDependencies: deps }));
  if (linkModules) fs.symlinkSync(path.join(SCRIPTS, "node_modules"), path.join(dir, "node_modules"));
}

// A project whose puppeteer-core loads but cannot launch Chrome.
function writeBrokenLauncher(dir) {
  const pkg = path.join(dir, "node_modules", "puppeteer-core");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "puppeteer-core", version: "0.0.1", main: "index.js" }));
  fs.writeFileSync(path.join(pkg, "index.js"), 'module.exports = { launch: async () => { throw new Error("stub launch failed"); } };\n');
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "fake-repo", devDependencies: { "puppeteer-core": "0.0.1" } }));
}

const experience = (name) => path.join(FIXTURE, "verify-fixture", "experiences", `${name}.json`);
const funnel = (name) => path.join(FIXTURE, "verify-fixture", "funnels", `${name}.json`);
const badFunnel = (name) => path.join(FIXTURE, "verify-fixture", "bad-funnels", `${name}.json`);

module.exports = { startServer, runScript, runExperience, countProfiles, makeTempRoot, makeWorkDir, writeRepo, writeBrokenLauncher, experience, funnel, badFunnel };
