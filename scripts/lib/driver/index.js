// Picks the browser tool. A project that lists Playwright or Puppeteer keeps its own.
// Anything else, or a project tool that will not load or launch, uses the plugin's copy.
const fs = require("fs");
const path = require("path");
const { withBrowser } = require("../browser");

const PLUGIN_DIR = path.join(__dirname, "..", "..");
const FAMILIES = {
  playwright: { packages: ["playwright", "@playwright/test", "playwright-core"], plugin: "playwright-core", adapter: "./playwright", api: (m) => m.chromium },
  puppeteer: { packages: ["puppeteer", "puppeteer-core"], plugin: "puppeteer-core", adapter: "./puppeteer", api: (m) => (m.launch ? m : m.default) },
};

function packageVersion(name, entry) {
  for (let dir = path.dirname(entry); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const file = path.join(dir, "package.json");
    if (!fs.existsSync(file)) continue;
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    if (pkg.name === name) return pkg.version;
  }
  throw new Error(`package.json not found for ${name}`);
}

function load({ family, name, dir, from }) {
  const entry = require.resolve(name, { paths: [dir] });
  const lib = FAMILIES[family].api(require(entry));
  if (!lib) throw new Error(`${name} does not expose the ${family} browser API`);
  const adapter = require(FAMILIES[family].adapter)(lib);
  return { adapter, info: { tool: family, version: packageVersion(name, entry), from, fallback_reason: null } };
}

function pluginTool(family) {
  return load({ family, name: FAMILIES[family].plugin, dir: PLUGIN_DIR, from: "plugin" });
}

function projectChoice(repo) {
  const file = path.join(repo, "package.json");
  if (!fs.existsSync(file)) return null;
  const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
  const listed = { ...pkg.devDependencies, ...pkg.dependencies };
  for (const [family, def] of Object.entries(FAMILIES)) {
    const name = def.packages.find((p) => p in listed);
    if (name) return { family, name };
  }
  return null;
}

// Opens one browser for the whole run and hands it to fn with the driver details.
// A project tool that will not load or launch is replaced by the plugin's Playwright, and the
// error text is kept. An error from fn itself is never a reason to switch tools.
async function withDriver({ repo, driver, auth }, fn) {
  const run = (found, use = fn) => {
    const fixture = auth && new URL(auth.origin);
    const port = fixture && (fixture.port || (fixture.protocol === "https:" ? "443" : "80"));
    const adapter = auth ? {
      launch: ({ args, ...opts }) => found.adapter.launch({
        ...opts,
        auth,
        // Cover requests outside the instrumented tab, including popups and workers.
        args: [...args, "--proxy-server=http://127.0.0.1:1", `--proxy-bypass-list=<-loopback>;${fixture.protocol}//${fixture.hostname}:${port}`],
      }),
    } : found.adapter;
    return withBrowser(adapter, (browser) => use(browser, found));
  };
  if (driver) return run(pluginTool(driver));
  const choice = repo ? projectChoice(repo) : null;
  if (!choice) return run(pluginTool("playwright"));
  let started = false;
  try {
    const found = load({ ...choice, dir: repo, from: "project" });
    return await run(found, (browser) => {
      started = true;
      return fn(browser, found);
    });
  } catch (e) {
    if (started) throw e;
    const fallback = pluginTool("playwright");
    fallback.info.fallback_reason = e.message;
    return run(fallback);
  }
}

module.exports = { withDriver };
