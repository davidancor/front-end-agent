// Screenshot a URL with one DOM assertion. Dark theme, 2x, full page.
// node shot.js <url> <out.png> [--width 1280] [--selector "h1"] [--regex "."] [--theme dark|light] [--viewport-only]
// Prints one JSON line. Exit 0 when the assertion passes, 1 when it fails, 2 on error.
// Playwright comes from this folder's own node_modules. Chrome is the installed app.
const fs = require("fs");
const path = require("path");
const { makeBlocker } = require("./lib/browser");
const { AUTH_FLAGS, AUTH_ARGS, loadAuth, AUTH_FAILURE } = require("./lib/driver/auth");
const { withDriver } = require("./lib/driver");

const USAGE = `usage: node shot.js <url> <out.png> [--width 1280] [--selector sel] [--regex re] [--theme dark|light] [--viewport-only] ${AUTH_ARGS}`;

function readArgs(argv) {
  const positional = [];
  const flags = {};
  const values = ["width", "selector", "regex", "theme", ...AUTH_FLAGS];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === "viewport-only") {
      flags[name] = true;
      continue;
    }
    if (!values.includes(name) || argv[i + 1] === undefined || argv[i + 1].startsWith("--")) throw new Error(USAGE);
    flags[name] = argv[++i];
  }
  if (positional.length !== 2) throw new Error(USAGE);
  const [url, out] = positional;
  return {
    url,
    out,
    auth: loadAuth(flags, url),
    width: Number(flags.width ?? "1280"),
    selector: flags.selector ?? flags["expect-selector"] ?? "body",
    regex: flags.regex ?? ".",
    theme: flags.theme ?? "dark",
    fullPage: !flags["viewport-only"],
  };
}

function textOf(selector) {
  const el = document.querySelector(selector);
  return el ? (el.textContent || "").trim().slice(0, 300) : null;
}

async function shoot(browser, a) {
  const page = await browser.newPage({ viewport: { width: a.width, height: 900, scale: 2, mobile: false }, theme: a.theme, block: makeBlocker(true) });
  const res = await page.goto(a.url, { timeout: 120000, idleMs: 120000 });
  if (!a.auth) await new Promise((r) => setTimeout(r, 800));
  const found = await page.evaluate(textOf, a.selector);
  const ok = found !== null && new RegExp(a.regex).test(found);
  fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
  await page.screenshot(a.out, { fullPage: a.fullPage });
  const line = { status: res.status, url: page.url(), width: a.width, theme: a.theme, selector: a.selector, regex: a.regex, found, ok, out: path.resolve(a.out) };
  return { line, ok };
}

async function main() {
  const a = readArgs(process.argv.slice(2));
  if (!a.url || !a.out) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const { line, ok } = await withDriver({ driver: "playwright", auth: a.auth }, async (browser) => {
    try {
      return await shoot(browser, a);
    } catch (error) {
      if (a.auth) throw new Error(AUTH_FAILURE);
      throw error;
    }
  });
  console.log(JSON.stringify(line));
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 2;
});
