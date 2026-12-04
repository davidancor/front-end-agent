// Crawls one site breadth first and writes a map of its pages and the links between them.
// node site-map.js <url> --out <dir> [--depth 2] [--max-pages 40] [--shots] [--draft-experiences] [--driver playwright|puppeteer]
// Writes <dir>/site-map.json, <dir>/site-map.mmd, with --shots a full-page PNG per page in <dir>/shots/,
// and with --draft-experiences one proposed experience per loaded page in <dir>/experiences/.
// Stdout is one JSON line: { out, pages, edges, failed }. Progress goes to stderr. Analytics stays blocked.
// The start page is depth 0, so --depth 2 loads pages up to two links from it. --max-pages counts every page the crawl tries.
// Same site means the same origin, taken from the start page after its redirects. Off-site links are left out.
// One page failing never ends the crawl. A failed page is a node with an error, and it has no links of its own.
// An edge joins two pages the crawl loaded, once per pair, with the zones (nav, header, footer, body) its links sat in.
// Exit 0: every page loaded. Exit 1: at least one page failed, start page included. Exit 2: bad arguments or no browser.
const fs = require("fs");
const path = require("path");
const { makeBlocker } = require("./lib/browser");
const { withDriver } = require("./lib/driver");
const { normalise, sameOrigin, isPage } = require("./lib/site-url");
const { buildGraph, toMermaid, draftExperiences } = require("./lib/site-graph");

const USAGE = "usage: node site-map.js <url> --out <dir> [--depth 2] [--max-pages 40] [--shots] [--draft-experiences] [--driver playwright|puppeteer]";
const VALUE_FLAGS = ["out", "depth", "max-pages", "driver"];
const SWITCH_FLAGS = ["shots", "draft-experiences"];
const VIEWPORT = { width: 1280, height: 800, scale: 1, mobile: false };
const LOAD_MS = 30000;
const IDLE_MS = 2000;

function whole(value, flag, min) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw new Error(`--${flag} takes a whole number of ${min} or more`);
  return n;
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) {
      positional.push(argv[i]);
      continue;
    }
    const name = argv[i].slice(2);
    if (SWITCH_FLAGS.includes(name)) {
      flags[name] = true;
      continue;
    }
    if (!VALUE_FLAGS.includes(name)) throw new Error(`unknown flag ${argv[i]}\n${USAGE}`);
    if (argv[i + 1] === undefined) throw new Error(`--${name} needs a value`);
    flags[name] = argv[++i];
  }
  if (positional.length !== 1) throw new Error(USAGE);
  const start = normalise(positional[0]);
  if (!start) throw new Error(`"${positional[0]}" is not an http or https URL\n${USAGE}`);
  if (!flags.out) throw new Error(`--out is required\n${USAGE}`);
  if (flags.driver && !["playwright", "puppeteer"].includes(flags.driver)) throw new Error("--driver takes playwright or puppeteer");
  return {
    start,
    out: path.resolve(flags.out),
    depth: whole(flags.depth ?? "2", "depth", 0),
    maxPages: whole(flags["max-pages"] ?? "40", "max-pages", 1),
    shots: Boolean(flags.shots),
    drafts: Boolean(flags["draft-experiences"]),
    driver: flags.driver || "playwright",
  };
}

// Runs in the page. Every link with its resolved address, its words, and where on the page it sits.
// Footer wins over nav so a link list inside a footer stays a footer link.
function linksInPage() {
  const zones = [["footer", "footer, [role=contentinfo]"], ["nav", "nav, [role=navigation]"], ["header", "header, [role=banner]"]];
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 80);
  return [...document.querySelectorAll("a[href]")]
    .filter((a) => typeof a.href === "string")
    .map((a) => {
      const zone = zones.find(([, selector]) => a.closest(selector));
      const img = a.querySelector("img[alt]");
      return { href: a.href, text: clean(a.innerText || a.getAttribute("aria-label") || a.title || (img && img.alt)), zone: zone ? zone[0] : "body" };
    });
}

// Loads one page and says what happened. A thrown navigation, no response, and a status of 400 or more
// all set `error`. A page that never rendered has no screenshot. Links are read only from a page that loaded, so a failed page contributes none.
async function visit(browser, url, shotFile) {
  const seen = { status: null, final: null, title: "", links: [], error: null, shot: false };
  const page = await browser.newPage({ viewport: VIEWPORT, theme: "light", block: makeBlocker(true) });
  try {
    const res = await page.gotoAllowingHttpErrors(url, { timeout: LOAD_MS, idleMs: IDLE_MS });
    seen.status = res.status;
    seen.final = page.url();
    if (res.status === null) seen.error = "no response";
    else if (res.status >= 400) seen.error = `HTTP ${res.status}`;
    if (!seen.error) {
      seen.title = (await page.evaluate(() => document.title)).trim();
      seen.links = await page.evaluate(linksInPage);
    }
    if (shotFile) {
      await page.screenshot(shotFile, { fullPage: true });
      seen.shot = true;
    }
  } catch (e) {
    seen.error = String(e.message || e).split("\n")[0].replace(/^page\.goto: /, "").slice(0, 200);
    // Chrome refuses a 4xx or 5xx answer with no body, so goto throws. The page's own event list still holds the status.
    const bad = page.drain().failed_requests.map((r) => r.match(/^(\d{3}) (.+)$/)).find((m) => m && m[2] === url);
    if (bad) {
      seen.status = Number(bad[1]);
      seen.error = `HTTP ${bad[1]}`;
    }
  } finally {
    await page.close().catch(() => {});
  }
  return seen;
}

// Breadth first, one page at a time. Returns the pages in load order.
async function crawl(browser, { start, out, depth, maxPages, shots }) {
  const pages = [];
  const queue = [{ key: start, level: 0 }];
  const queued = new Set([start]);
  let origin = new URL(start).origin;
  while (queue.length && pages.length < maxPages) {
    const { key, level } = queue.shift();
    const shot = shots ? `shots/n${pages.length + 1}.png` : null;
    const seen = await visit(browser, key, shot && path.join(out, shot));
    const final = seen.final && normalise(seen.final);
    if (!pages.length && final) origin = new URL(final).origin;
    if (final) queued.add(final);
    const links = final && !seen.error && sameOrigin(final, origin)
      ? seen.links.flatMap((l) => {
          const to = normalise(l.href);
          return to && sameOrigin(to, origin) && isPage(to) ? [{ key: to, text: l.text, zone: l.zone }] : [];
        })
      : [];
    pages.push({ key, depth: level, status: seen.status, title: seen.title, final, error: seen.error, links, shot: seen.shot ? shot : null });
    console.error(`${pages.length} ${seen.error || seen.status} ${key}`);
    if (level >= depth) continue;
    for (const link of links) {
      if (queued.has(link.key)) continue;
      queued.add(link.key);
      queue.push({ key: link.key, level: level + 1 });
    }
  }
  return pages;
}

function writeFiles(opts, graph) {
  const { out } = opts;
  const map = { start: opts.start, crawled_at: new Date().toISOString(), depth: opts.depth, max_pages: opts.maxPages, nodes: graph.nodes, edges: graph.edges };
  fs.writeFileSync(path.join(out, "site-map.json"), JSON.stringify(map, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "site-map.mmd"), toMermaid(graph));
  if (!opts.drafts) return;
  const dir = path.join(out, "experiences");
  fs.mkdirSync(dir, { recursive: true });
  for (const { name, experience } of draftExperiences(graph.nodes)) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(experience, null, 2) + "\n");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(opts.shots ? path.join(opts.out, "shots") : opts.out, { recursive: true });
  const pages = await withDriver({ driver: opts.driver }, (browser) => crawl(browser, opts));
  const graph = buildGraph(pages);
  writeFiles(opts, graph);
  const failed = graph.nodes.filter((n) => n.error).length;
  console.log(JSON.stringify({ out: opts.out, pages: graph.nodes.length, edges: graph.edges.length, failed }));
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 2;
});
