// Screenshot a URL with one DOM assertion. Dark theme, 2x, full page.
// node shot.js <url> <out.png> [--width 1280] [--selector "h1"] [--regex "."] [--theme dark|light] [--viewport-only]
// Prints one JSON line. Exit 0 when the assertion passes, 1 when it fails, 2 on error.
// Playwright comes from this folder's own node_modules. Chrome is the installed app.
const fs = require("fs");
const path = require("path");
const { makeBlocker } = require("./lib/browser");
const { withDriver } = require("./lib/driver");

const USAGE = "usage: node shot.js <url> <out.png> [--width 1280] [--selector sel] [--regex re] [--theme dark|light] [--viewport-only]";

function readArgs(argv) {
  const positional = argv.filter((a) => !a.startsWith("--"));
  const opt = (name, def) => {
    const i = argv.indexOf("--" + name);
    return i === -1 ? def : argv[i + 1];
  };
  const [url, out] = positional;
  return {
    url,
    out,
    width: Number(opt("width", "1280")),
    selector: opt("selector", "body"),
    regex: opt("regex", "."),
    theme: opt("theme", "dark"),
    fullPage: !argv.includes("--viewport-only"),
  };
}

function textOf(selector) {
  const el = document.querySelector(selector);
  return el ? (el.textContent || "").trim().slice(0, 300) : null;
}

async function shoot(browser, a) {
  const page = await browser.newPage({ viewport: { width: a.width, height: 900, scale: 2, mobile: false }, theme: a.theme, block: makeBlocker(true) });
  const res = await page.goto(a.url, { timeout: 120000, idleMs: 120000 });
  await new Promise((r) => setTimeout(r, 800));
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
  const { line, ok } = await withDriver({ driver: "playwright" }, (browser) => shoot(browser, a));
  console.log(JSON.stringify(line));
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 2;
});
