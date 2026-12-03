// site-map.js checks for run-fixture.js. The crawl runs against the linked pages in fixture/site/map, served by a small
// server of its own: /about and /about/ both answer, /gone is a 404 with no body, and a request for the host name
// localhost redirects to 127.0.0.1. Every crawl launches Chrome once, so the crawls are few. The URL rules and the
// graph builders are pure, so they are checked directly.
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const H = require("./harness");
const { loadInput } = require("../lib/load");
const { normalise, sameOrigin, isPage } = require("../lib/site-url");
const { buildGraph, toMermaid, draftExperiences } = require("../lib/site-graph");

const MAP_DIR = path.join(__dirname, "fixture", "site", "map");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function startServer() {
  let port;
  const server = http.createServer((req, res) => {
    const name = req.url.split("?")[0].replace(/^\/+|\/+$/g, "") || "index";
    const file = path.join(MAP_DIR, `${name}.html`);
    if ((req.headers.host || "").startsWith("localhost")) {
      res.writeHead(302, { location: `http://127.0.0.1:${port}${req.url}` });
      return res.end();
    }
    if (name === "nope") {
      res.statusCode = 404;
      res.setHeader("content-type", "text/html; charset=utf-8");
      return res.end("<!doctype html><title>Not found</title><h1>Not found</h1>");
    }
    if (!/^[a-z-]+$/.test(name) || !fs.existsSync(file)) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      resolve({ server, port });
    });
  });
}

async function crawl(work, name, url, more = []) {
  const out = path.join(work, `map-${name}`);
  const run = await H.runScript("site-map.js", [url, "--out", out, ...more]);
  const lines = run.stdout.trim().split("\n").filter(Boolean);
  run.out = out;
  if (lines.length !== 1) run.problem = `stdout holds ${lines.length} lines, expected one JSON line`;
  else run.line = JSON.parse(lines[0]);
  const file = path.join(out, "site-map.json");
  if (fs.existsSync(file)) run.map = JSON.parse(fs.readFileSync(file, "utf8"));
  return run;
}

async function runSiteMap(work) {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  try {
    const runs = { base, port };
    runs.full = await crawl(work, "full", base + "/", ["--shots", "--draft-experiences"]);
    runs.puppeteer = await crawl(work, "puppeteer", base + "/", ["--driver", "puppeteer", "--shots"]);
    runs.depth1 = await crawl(work, "depth1", base + "/", ["--depth", "1"]);
    runs.max2 = await crawl(work, "max2", base + "/", ["--max-pages", "2"]);
    runs.redirect = await crawl(work, "redirect", `http://localhost:${port}/`, ["--depth", "1"]);
    runs.lost = await crawl(work, "lost", base + "/nope", ["--shots"]);
    runs.dead = await crawl(work, "dead", "http://127.0.0.1:1/");
    runs.noOut = await H.runScript("site-map.js", [base + "/"]);
    runs.badUrl = await H.runScript("site-map.js", ["mailto:a@b.c", "--out", path.join(work, "map-bad")]);
    runs.badDepth = await H.runScript("site-map.js", [base + "/", "--out", path.join(work, "map-bad"), "--depth", "x"]);
    return runs;
  } finally {
    server.close();
  }
}

const urlsOf = (map) => map.nodes.map((n) => n.url.replace(/^http:\/\/[^/]+/, ""));
const nodeAt = (map, p) => map.nodes.find((n) => n.url.replace(/^http:\/\/[^/]+/, "") === p);

function finished(run, code) {
  assert.ok(!run.problem, run.problem);
  assert.strictEqual(run.code, code, `exit code, stderr: ${run.stderr.trim().slice(0, 300)}`);
  assert.ok(run.map, "site-map.json was written");
}

function verifyUrlRules() {
  const base = "http://127.0.0.1:3000/a/b";
  assert.strictEqual(normalise("/a", base), normalise("/a/", base), "a trailing slash is not a new page");
  assert.strictEqual(normalise("/a#team", base), normalise("/a", base), "the hash is dropped");
  assert.strictEqual(normalise("/a?utm_source=x&utm_medium=y&gclid=1&fbclid=2", base), normalise("/a", base), "tracking parameters are dropped");
  assert.strictEqual(normalise("/a?page=2&sort=up", base), normalise("/a?sort=up&page=2", base), "the same query in another order is one page");
  assert.notStrictEqual(normalise("/a?page=2", base), normalise("/a", base), "a real query parameter is kept");
  assert.strictEqual(normalise("/", base), "http://127.0.0.1:3000/", "the root keeps its slash");
  assert.strictEqual(normalise("c", base), "http://127.0.0.1:3000/a/c", "a relative link resolves against the page");
  for (const href of ["mailto:a@b.c", "tel:123", "javascript:void(0)", "ftp://example.com/x"]) assert.strictEqual(normalise(href, base), null, `${href} is not a page`);
  assert.strictEqual(isPage("http://x.test/guide.pdf"), false, "a file link is not a page");
  assert.strictEqual(isPage("http://x.test/guide"), true);
}

// The origin is compared as parsed parts. A prefix test passes the first three of these wrongly.
function verifySameOrigin() {
  const origin = "http://127.0.0.1:3000";
  assert.strictEqual(sameOrigin("http://127.0.0.1:3000/x", origin), true);
  assert.strictEqual(sameOrigin("http://127.0.0.1:30001/x", origin), false, "port 30001 is not port 3000");
  assert.strictEqual(sameOrigin("http://127.0.0.1:3000.evil.test/x", origin), false);
  assert.strictEqual(sameOrigin("http://example.com.evil.test/", "http://example.com"), false, "a longer host name is another site");
  assert.strictEqual(sameOrigin("https://example.com/", "http://example.com"), false, "another scheme is another origin");
  assert.strictEqual(sameOrigin("http://EXAMPLE.com/", "http://example.com"), true, "host case does not matter");
  assert.strictEqual(sameOrigin("not a url", origin), false);
}

function verifyGraph({ full }) {
  finished(full, 1);
  const { map } = full;
  assert.deepStrictEqual(urlsOf(map), ["/", "/about", "/pricing", "/gone", "/contact", "/team"], "six pages, in the order the crawl loaded them");
  assert.deepStrictEqual(map.nodes.map((n) => n.id), ["n1", "n2", "n3", "n4", "n5", "n6"]);
  assert.strictEqual(map.edges.length, 18, "one edge per pair of pages");
  const text = JSON.stringify(map);
  assert.ok(!text.includes("utm_") && !text.includes("#features") && !/about\//.test(text), "no tracking parameter, hash, or trailing-slash twin became a page");
  assert.ok(!text.includes("example.org") && !text.includes("guide.pdf") && !text.includes("mailto"), "no off-site link, file, or mail link is in the map");
  assert.ok(!map.nodes.some((n) => n.url.includes("careers")), "a page one step past --depth 2 is not loaded");
  const ids = new Set(map.nodes.map((n) => n.id));
  assert.ok(map.edges.every((e) => ids.has(e.from) && ids.has(e.to)), "every edge joins two pages the crawl loaded");
  assert.ok(map.edges.every((e) => e.from !== e.to), "no page links to itself in the map");
  assert.strictEqual(new Set(map.edges.map((e) => `${e.from}>${e.to}`)).size, map.edges.length, "one edge per pair, however many links");
  const aboutEdge = map.edges.find((e) => e.from === "n1" && e.to === "n2");
  assert.deepStrictEqual([...aboutEdge.zones].sort(), ["body", "nav"], "the nav link and the trailing-slash link in the body are one edge");
  assert.strictEqual(aboutEdge.text, "About", "the first link's words");
  assert.deepStrictEqual(map.edges.find((e) => e.from === "n1" && e.to === "n5").zones, ["footer"]);
  assert.deepStrictEqual(map.nodes.map((n) => n.in_nav), [true, true, true, false, false, false], "home, about, and pricing are linked from a nav, contact only from a footer, team only from a body");
  assert.ok(map.nodes.every((n) => n.screenshot !== undefined && typeof n.depth === "number"), "node fields are present");
  assert.deepStrictEqual(map.nodes.map((n) => n.depth), [0, 1, 1, 1, 1, 2]);
  assert.strictEqual(nodeAt(map, "/").title, "Map fixture home");
}

// The same fixture on the other driver gives the same pages, the same edges, and the same failure.
function verifyPuppeteer({ full, puppeteer }) {
  finished(puppeteer, 1);
  const edgesOf = (map) => map.edges.map((e) => `${e.from}>${e.to}:${[...e.zones].sort()}`);
  assert.deepStrictEqual(urlsOf(puppeteer.map), urlsOf(full.map));
  assert.deepStrictEqual(edgesOf(puppeteer.map), edgesOf(full.map));
  assert.deepStrictEqual(puppeteer.map.nodes.map((n) => [n.status, n.in_nav, n.title]), full.map.nodes.map((n) => [n.status, n.in_nav, n.title]));
  assert.strictEqual(nodeAt(puppeteer.map, "/gone").error, "HTTP 404");
  // Puppeteer returns the empty 404 as a response, so that page renders and gets a shot. Playwright's goto throws.
  puppeteer.map.nodes.filter((n) => n.status === 200).forEach((n) => assert.ok(fs.statSync(path.join(puppeteer.out, n.screenshot)).size > 100, `${n.screenshot} is written`));
}

function verifyBrokenPage({ full }) {
  const { map, line } = full;
  const gone = nodeAt(map, "/gone");
  assert.strictEqual(gone.status, 404);
  assert.strictEqual(gone.error, "HTTP 404");
  assert.ok(!map.edges.some((e) => e.from === gone.id), "a failed page has no links of its own");
  assert.ok(map.edges.some((e) => e.to === gone.id), "the page that links to it is still in the map");
  assert.deepStrictEqual([line.pages, line.edges, line.failed], [6, 18, 1], `stdout line: ${JSON.stringify(line)}`);
  assert.strictEqual(path.resolve(line.out), full.out);
  assert.strictEqual(map.nodes.filter((n) => n.error).length, 1, "only the broken link failed");
}

function verifyMermaid({ full }) {
  const lines = fs.readFileSync(path.join(full.out, "site-map.mmd"), "utf8").trim().split("\n");
  assert.strictEqual(lines[0], "flowchart TD");
  const nodeLines = lines.filter((l) => /^\s+n\d+\[/.test(l));
  assert.strictEqual(nodeLines.length, 6);
  nodeLines.forEach((l) => assert.ok(/^\s+n\d+\["[^"[\]()|#<>`]*"\]$/.test(l), `a label with nothing that ends it early: ${l}`));
  assert.strictEqual(lines.filter((l) => /^\s+n\d+ -->/.test(l)).length, 18, "one arrow per edge");
  assert.ok(lines.some((l) => l.includes("n1 -->|About| n2")), "an arrow carries the link words");
  assert.ok(lines.includes("  class n4 failed"), "the broken page is marked");
  const team = nodeLines.find((l) => l.includes("n6["));
  assert.ok(team.includes("Team") && team.includes("2026"), `the quoted and bracketed title keeps its words: ${team}`);
}

function verifyMermaidStrips() {
  const nodes = [{ id: "n1", url: "http://x.test/a", title: 'Say "hi" [now] (soon) {x} | #1 <b> `c`\nnext;', error: null }];
  const text = toMermaid({ nodes, edges: [{ from: "n1", to: "n1", text: 'a "b" | c', zones: [] }] });
  const [, node, arrow] = text.trim().split("\n");
  assert.ok(/^ {2}n1\["[^"[\]()|#<>`{};\n]*"\]$/.test(node), `node line: ${node}`);
  assert.ok(/^ {2}n1 -->\|[^"[\]()|#<>`{};]*\| n1$/.test(arrow), `arrow line: ${arrow}`);
}

// Link text with no letter or digit, such as an arrow, cleans to nothing. It makes no empty label, and a later worded link names the edge.
function verifyEdgeWords() {
  const page = (key, links) => ({ key, depth: 0, status: 200, title: "", final: null, error: null, links, shot: null });
  const graph = buildGraph([
    page("http://x.test/", [{ key: "http://x.test/b", text: "\u2192", zone: "body" }, { key: "http://x.test/b", text: "Pricing", zone: "nav" }, { key: "http://x.test/c", text: "\u00bb", zone: "body" }]),
    page("http://x.test/b", []),
    page("http://x.test/c", []),
  ]);
  assert.deepStrictEqual(graph.edges.map((e) => e.text), ["Pricing", "\u00bb"], "a worded link replaces a symbol-only text, and a lone symbol stays");
  const arrows = toMermaid(graph).split("\n").filter((l) => l.includes("-->"));
  assert.deepStrictEqual(arrows, ["  n1 -->|Pricing| n2", "  n1 --> n3"], "no empty pipes");
}

function verifyShots({ full }) {
  assert.strictEqual(fs.readdirSync(path.join(full.out, "shots")).length, 5, "one PNG per page that rendered");
  for (const n of full.map.nodes.filter((x) => x.status === 200)) {
    assert.strictEqual(n.screenshot, `shots/${n.id}.png`);
    const bytes = fs.readFileSync(path.join(full.out, n.screenshot));
    assert.ok(bytes.length > 100 && bytes.subarray(0, 8).equals(PNG), `${n.screenshot} is a PNG`);
  }
  assert.strictEqual(nodeAt(full.map, "/gone").screenshot, null, "the 404 with no body never rendered, so it has no shot");
}

function verifyNoShots({ depth1 }) {
  assert.ok(!fs.existsSync(path.join(depth1.out, "shots")), "no shots folder without --shots");
  assert.ok(depth1.map.nodes.every((n) => n.screenshot === null));
  assert.ok(!fs.existsSync(path.join(depth1.out, "experiences")), "no drafts without --draft-experiences");
}

// loadInput is the validator experience.js uses. It reads every .json file in the folder against the schema.
function verifyDrafts({ full }) {
  const dir = path.join(full.out, "experiences");
  const { experiences, problems } = loadInput(dir);
  assert.deepStrictEqual(problems, [], "every draft validates against experience.schema.json");
  assert.strictEqual(experiences.length, 5, "one draft per page that loaded, none for the broken page");
  const names = experiences.map((e) => e.experience.name);
  assert.deepStrictEqual([...names].sort(), ["about", "contact", "home", "pricing", "team"]);
  assert.ok(experiences.every((e) => e.experience.status === "proposed"), "every draft is proposed");
  assert.ok(experiences.every((e) => e.experience.steps.length > 0 && e.experience.steps.every((s) => s.do === "shot")), "every draft is shot steps");
  assert.ok(experiences.every((e) => path.basename(e.file, ".json") === e.experience.name), "the file name is the experience name");
  assert.strictEqual(experiences.find((e) => e.experience.name === "about").experience.path, "/about");
  assert.ok(experiences.find((e) => e.experience.name === "team").experience.goal.includes('The "Team"'), "the goal carries the page title");
}

function verifyDraftNames() {
  const node = (url, title = "") => ({ url, title, error: null });
  const drafts = draftExperiences([node("http://x.test/"), node("http://x.test/a/b"), node("http://x.test/a-b"), node("http://x.test/home"), node("http://x.test/Pricing?Plan=Pro"), { url: "http://x.test/bad", title: "", error: "HTTP 500" }]);
  assert.deepStrictEqual(drafts.map((d) => d.name), ["home", "a-b", "a-b-2", "home-2", "pricing-plan-pro"], "the root is home, a repeat gets a number, a failed page gets no draft");
  const ids = new Set();
  drafts.forEach((d) => assert.ok(/^[a-z0-9][a-z0-9_-]*$/.test(d.name) && !ids.has(d.name) && ids.add(d.name), `name ${d.name}`));
}

function verifyDepth({ depth1 }) {
  finished(depth1, 1);
  assert.deepStrictEqual(urlsOf(depth1.map), ["/", "/about", "/pricing", "/gone", "/contact"], "--depth 1 stops at the pages home links to");
  assert.strictEqual(depth1.map.edges.length, 13);
  const ids = new Set(depth1.map.nodes.map((n) => n.id));
  assert.ok(depth1.map.edges.every((e) => ids.has(e.from) && ids.has(e.to)), "about links to team, which was not loaded, and that link made no edge");
}

function verifyMaxPages({ max2 }) {
  finished(max2, 0);
  assert.deepStrictEqual(urlsOf(max2.map), ["/", "/about"], "--max-pages 2 stops after two pages");
  assert.deepStrictEqual(max2.map.edges.map((e) => `${e.from}>${e.to}`), ["n1>n2", "n2>n1"], "only links between those two pages");
  assert.strictEqual(max2.line.failed, 0);
}

// localhost answers with a redirect to 127.0.0.1. The site is the place the start page ended up.
function verifyRedirect({ redirect, port }) {
  finished(redirect, 1);
  const { nodes } = redirect.map;
  assert.deepStrictEqual(nodes.map((n) => n.url.replace(/^http:\/\/[^/]+/, "")), ["/", "/about", "/pricing", "/gone", "/contact"], "the redirect did not cut the crawl short or add a second home page");
  assert.strictEqual(nodes[0].url, `http://localhost:${port}/`);
  assert.strictEqual(nodes[0].final_url, `http://127.0.0.1:${port}/`);
  assert.ok(nodes.slice(1).every((n) => n.url.startsWith(`http://127.0.0.1:${port}/`) && n.final_url === undefined));
  assert.strictEqual(redirect.map.edges.length, 13, "links back to the final address reach the start page");
}

// A 404 that has a body renders, so its shot is taken. A 404 with no body made goto throw, and the status was still read.
function verifyLostStart({ lost }) {
  finished(lost, 1);
  const [node] = lost.map.nodes;
  assert.deepStrictEqual([lost.line.pages, lost.line.edges, lost.line.failed], [1, 0, 1]);
  assert.deepStrictEqual([node.status, node.error], [404, "HTTP 404"]);
  assert.strictEqual(node.screenshot, "shots/n1.png", "the page that rendered has its shot");
  assert.ok(fs.existsSync(path.join(lost.out, node.screenshot)));
}

function verifyDeadStart({ dead }) {
  assert.ok(!dead.problem, dead.problem);
  assert.strictEqual(dead.code, 1, `a start page that will not load is a failed page, stderr: ${dead.stderr.trim().slice(0, 300)}`);
  assert.deepStrictEqual([dead.line.pages, dead.line.edges, dead.line.failed], [1, 0, 1]);
  const [node] = dead.map.nodes;
  assert.strictEqual(node.status, null);
  assert.ok(node.error && node.error.length > 0, "the node says why");
  assert.ok(fs.existsSync(path.join(dead.out, "site-map.mmd")), "the files are written");
}

function verifyUsage({ noOut, badUrl, badDepth }) {
  for (const [run, word, usage] of [[noOut, "--out", true], [badUrl, "http", true], [badDepth, "--depth", false]]) {
    assert.strictEqual(run.code, 2, `exit code, stderr: ${run.stderr.trim()}`);
    assert.strictEqual(run.stdout.trim(), "", "nothing on stdout");
    assert.ok(run.stderr.includes(word) && (!usage || run.stderr.includes("usage")), `the message names the problem: ${run.stderr.trim()}`);
  }
}

const checks = [
  ["site map: a trailing slash, a hash, and tracking parameters make no new page, and links resolve against the page", verifyUrlRules],
  ["site map: same site is the same parsed origin, not a string prefix", verifySameOrigin],
  ["site map: pages, edges, collapsed duplicates, no off-site or file links, nav flags, and no edge to an unloaded page", verifyGraph],
  ["site map: a broken link is a failed node with no links, the crawl goes on, and stdout counts it", verifyBrokenPage],
  ["site map: Puppeteer finds the same pages, edges, and failure as Playwright", verifyPuppeteer],
  ["site map: the Mermaid chart has one node and one arrow each, and a title with quotes and brackets stays inside its label", verifyMermaid],
  ["site map: Mermaid labels lose quotes, brackets, pipes, hashes, backticks, and line breaks", verifyMermaidStrips],
  ["site map: link text with no letters makes no empty Mermaid label, and a worded link names the edge", verifyEdgeWords],
  ["site map: --shots writes a full-page PNG per page that rendered in shots/", verifyShots],
  ["site map: without --shots or --draft-experiences it writes neither", verifyNoShots],
  ["site map: --draft-experiences writes proposed experiences that validate, for loaded pages only", verifyDrafts],
  ["site map: draft names are valid, unique, and numbered on a repeat", verifyDraftNames],
  ["site map: --depth 1 stops one link out", verifyDepth],
  ["site map: --max-pages 2 stops after two pages", verifyMaxPages],
  ["site map: a start page that redirects sets the site, and the crawl keeps going", verifyRedirect],
  ["site map: a start page that answers 404 is one failed page with its status and its shot, exit 1", verifyLostStart],
  ["site map: a start page that will not load is one failed page, written out, exit 1", verifyDeadStart],
  ["site map: a missing --out, a bad URL, and a bad --depth exit 2 and print nothing on stdout", verifyUsage],
];

module.exports = { runSiteMap, checks };
