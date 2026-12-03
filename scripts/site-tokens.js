// Reads the design values a live site really uses: colours, fonts by role, radii, spacing, and every :root variable.
// node site-tokens.js <url> --out <dir> [--driver playwright|puppeteer]
// Opens the page at 375 and 1280 px, in light and dark, with analytics blocked. Nothing is clicked, no model is called.
// Writes <dir>/site-tokens.json, <dir>/viewport-<phone|desktop>-<light|dark>.png, and <dir>/page.md (words of the desktop light pass).
// Stdout is one JSON line. Exit 0 when written, 2 on a usage error, a failed load, or an HTTP error status.
const fs = require("fs");
const path = require("path");
const { makeBlocker } = require("./lib/browser");
const { withDriver } = require("./lib/driver");
const { toMarkdown } = require("./lib/facts");
const F = require("./lib/page-facts");
const T = require("./lib/token-facts");

const USAGE = "usage: node site-tokens.js <url> --out <dir> [--driver playwright|puppeteer]";
const SIZES = {
  desktop: { width: 1280, height: 800, scale: 1, mobile: false },
  phone: { width: 375, height: 812, scale: 2, mobile: true },
};
const THEMES = ["light", "dark"];
const IDLE_MS = 3000;

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) {
      positional.push(argv[i]);
      continue;
    }
    const name = argv[i].slice(2);
    if (!["out", "driver"].includes(name)) throw new Error(`unknown flag ${argv[i]}\n${USAGE}`);
    if (argv[i + 1] === undefined) throw new Error(`--${name} needs a value`);
    flags[name] = argv[++i];
  }
  if (positional.length !== 1 || !flags.out) throw new Error(USAGE);
  try {
    new URL(positional[0]);
  } catch {
    throw new Error(`"${positional[0]}" is not a URL`);
  }
  if (flags.driver && !["playwright", "puppeteer"].includes(flags.driver)) throw new Error("--driver takes playwright or puppeteer");
  return { url: positional[0], out: flags.out, driver: flags.driver || null };
}

async function readPass(browser, { url, out, size, theme }) {
  const page = await browser.newPage({ viewport: SIZES[size], theme, block: makeBlocker(true) });
  try {
    const res = await page.goto(url, { idleMs: IDLE_MS });
    if (res.status === null || res.status >= 400) throw new Error(`${url} answered HTTP ${res.status}`);
    const raw = await page.evaluate(T.tokensInPage, { roles: T.ROLE_SELECTORS, cell: T.CELL_PX });
    const shot = `viewport-${size}-${theme}.png`;
    await page.screenshot(path.join(out, shot));
    const pass = { size, theme, viewport: raw.viewport, shot, ...T.shapePass(raw, await page.evaluate(F.radii)) };
    const markdown = size === "desktop" && theme === "light" ? toMarkdown(await page.evaluate(F.mainHtml)) : null;
    return { pass, markdown, status: res.status, finalUrl: res.url };
  } finally {
    await page.close().catch(() => {});
  }
}

async function capture({ url, out, driver }) {
  fs.mkdirSync(out, { recursive: true });
  const passes = {};
  let first = null;
  let markdown = "";
  const info = await withDriver({ driver }, async (browser, found) => {
    for (const size of Object.keys(SIZES)) {
      for (const theme of THEMES) {
        const read = await readPass(browser, { url, out, size, theme });
        passes[`${size}-${theme}`] = read.pass;
        first ||= read;
        if (read.markdown !== null) markdown = read.markdown;
      }
    }
    return found.info;
  });
  const tokens = {
    schema_version: 1,
    url,
    final_url: first.finalUrl,
    status: first.status,
    captured_at: new Date().toISOString(),
    driver: info,
    sizes: { phone: SIZES.phone.width, desktop: SIZES.desktop.width },
    passes,
  };
  fs.writeFileSync(path.join(out, "site-tokens.json"), JSON.stringify(tokens, null, 2));
  fs.writeFileSync(path.join(out, "page.md"), markdown);
  return { tokens, shots: Object.values(passes).map((p) => p.shot) };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    const { tokens, shots } = await capture(args);
    console.log(JSON.stringify({ ok: true, out: args.out, url: tokens.final_url, status: tokens.status, passes: Object.keys(tokens.passes), tokens: "site-tokens.json", page: "page.md", shots, driver: tokens.driver }));
  } catch (e) {
    const error = String((e && e.message) || e);
    console.error(error);
    console.log(JSON.stringify({ ok: false, error: error.split("\n")[0] }));
    process.exitCode = 2;
  }
}

main();
