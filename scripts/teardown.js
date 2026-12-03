// Tear down named sites section by section: a cropped screenshot and the words, word for word.
// node teardown.js --outline <url>            prints the page's blocks, one JSON line each, to pick selectors from
// node teardown.js <sites.json> --out <dir>   captures every site's sections into <dir>
// sites.json: { "sites": [ { "name", "url", "scope": "full|visual|copy", "sections": { "<section>": "<selector>" | { "url", "selector" } | null } } ] }
// Writes <dir>/manifest.json for pick-page.py, <dir>/copy.json, and per site <n>-<slug>/<section>.png, <section>.txt, page.md.
// Never clicks. Analytics stays blocked. Cookie and consent overlays are hidden with CSS before each shot. Exit 0 when every site loaded, 1 when one failed, 2 on a usage error.
const fs = require("fs");
const path = require("path");
const { makeBlocker } = require("./lib/browser");
const { withDriver } = require("./lib/driver");
const { toMarkdown } = require("./lib/facts");
const F = require("./lib/page-facts");

const USAGE = "usage: node teardown.js --outline <url> | node teardown.js <sites.json> --out <dir>";
const SECTIONS = ["nav", "hero", "offer", "proof", "cta", "pricing"];
const VIEWPORT = { width: 1280, height: 900, scale: 2, mobile: false };
const MAX_CLIP_PX = 2400;
const MAX_TEXT = 4000;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Runs in the page. Every block a section could live in, top to bottom, with a selector that finds it again.
function outlineInPage() {
  const pathOf = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) {
        parts.unshift(`#${e.id}`);
        break;
      }
      const same = [...e.parentElement.children].filter((c) => c.tagName === e.tagName);
      parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
    }
    return parts[0] && parts[0].startsWith("#") ? parts.join(" > ") : ["body", ...parts].join(" > ");
  };
  const picked = new Set(document.querySelectorAll("header, nav, footer, section, main > *, [class*=hero i], [class*=pricing i]"));
  if (!document.querySelector("main")) [...document.body.children].forEach((c) => picked.add(c));
  return [...picked]
    .map((el) => {
      const r = el.getBoundingClientRect();
      const text = (el.innerText || "").replace(/\s+/g, " ").trim();
      const heading = el.querySelector("h1, h2, h3");
      return {
        selector: pathOf(el),
        y: Math.round(r.top + window.scrollY),
        height: Math.round(r.height),
        heading: heading ? heading.innerText.trim().slice(0, 100) : null,
        text: text.slice(0, 120),
        chars: text.length,
        links: el.querySelectorAll("a, button").length,
        price: /[$€£]\s?\d/.test(text),
      };
    })
    .filter((b) => b.height > 40 && b.chars > 0)
    .sort((a, b) => a.y - b.y)
    .slice(0, 80);
}

// Runs in the page. Scroll-in effects keep a section hidden until it has been on screen once.
async function revealInPage() {
  for (let y = 0; y < document.body.scrollHeight; y += 600) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 120));
  }
  window.scrollTo(0, 0);
}

// Runs in the page. Hides cookie and consent overlays with CSS, so they never cover a shot.
// Nothing is clicked and no consent is given; the banner just stops rendering.
function hideConsentInPage() {
  const known = "#CybotCookiebotDialog, #onetrust-consent-sdk, #cookiefirst-root, .cky-consent-container, #usercentrics-root, .fs-cc-components";
  const hide = (el) => el.style.setProperty("display", "none", "important");
  document.querySelectorAll(known).forEach(hide);
  for (const el of document.body.querySelectorAll("*")) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") continue;
    if (el.querySelector("main, h1, nav")) continue;
    const text = el.innerText || "";
    if (text.length < 2000 && /cookie|consent|your privacy/i.test(text)) hide(el);
  }
}

// Runs in the page. Scrolls through one section and stops at its top, so scroll-in
// animations and lazy images that reset off screen are showing at capture time.
async function revealSectionInPage(selector) {
  const el = document.querySelector(selector);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY;
  const bottom = top + el.getBoundingClientRect().height;
  for (let y = Math.max(0, top - 300); y < bottom; y += 300) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 150));
  }
  window.scrollTo(0, Math.max(0, top - 80));
  await new Promise((r) => setTimeout(r, 1500));
}

// Runs in the page. The section's box in document pixels and its words.
function sectionInPage(selector) {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    box: { x: Math.max(0, r.left + window.scrollX), y: Math.max(0, r.top + window.scrollY), width: r.width, height: r.height },
    text: (el.innerText || "").trim(),
  };
}

async function open(browser, url) {
  const page = await browser.newPage({ viewport: VIEWPORT, theme: "dark", block: makeBlocker(true) });
  const res = await page.goto(url, { timeout: 120000, idleMs: 15000 });
  await page.evaluate(revealInPage);
  await new Promise((r) => setTimeout(r, 1200));
  return { page, status: res.status };
}

async function outline(browser, url) {
  const { page, status } = await open(browser, url);
  console.log(JSON.stringify({ url: page.url(), status }));
  for (const block of await page.evaluate(outlineInPage)) console.log(JSON.stringify(block));
}

const targetOf = (site, value) => (typeof value === "string" ? { url: site.url, selector: value } : { url: value.url || site.url, selector: value.selector });

async function captureSite(browser, site, n, out) {
  const dir = `${n}-${slug(site.name)}`;
  fs.mkdirSync(path.join(out, dir), { recursive: true });
  const pages = new Map();
  const pageFor = async (url) => {
    if (!pages.has(url)) pages.set(url, await open(browser, url));
    return pages.get(url).page;
  };
  const home = await pageFor(site.url);
  fs.writeFileSync(path.join(out, dir, "page.md"), toMarkdown(await home.evaluate(F.mainHtml)));
  const rows = [];
  for (const section of SECTIONS) {
    const value = (site.sections || {})[section];
    if (!value) {
      rows.push({ section, found: false, note: "none on the site" });
      continue;
    }
    const target = targetOf(site, value);
    const page = await pageFor(target.url);
    await page.evaluate(revealSectionInPage, target.selector);
    await page.evaluate(hideConsentInPage);
    const got = await page.evaluate(sectionInPage, target.selector);
    if (!got) {
      rows.push({ section, url: target.url, selector: target.selector, found: false, note: "selector not found" });
      continue;
    }
    const row = { section, url: target.url, selector: target.selector, found: true };
    if (section === "pricing") row.choices = await page.evaluate(F.choices, target.selector);
    if (site.scope !== "visual") {
      row.text = got.text.slice(0, MAX_TEXT);
      row.text_file = path.join(dir, `${section}.txt`);
      fs.writeFileSync(path.join(out, row.text_file), got.text);
    }
    if (site.scope !== "copy") {
      row.file = path.join(dir, `${section}.png`);
      row.clipped = got.box.height > MAX_CLIP_PX;
      await page.screenshot(path.join(out, row.file), { clip: { ...got.box, height: Math.min(got.box.height, MAX_CLIP_PX) } });
    }
    rows.push(row);
  }
  for (const { page } of pages.values()) await page.close().catch(() => {});
  return { name: site.name, url: site.url, scope: site.scope || "full", n, status: pages.get(site.url).status, page_md: path.join(dir, "page.md"), sections: rows };
}

async function capture(browser, sitesFile, out) {
  const { sites } = JSON.parse(fs.readFileSync(sitesFile, "utf8"));
  fs.mkdirSync(out, { recursive: true });
  const results = [];
  for (const [i, site] of sites.entries()) {
    try {
      results.push(await captureSite(browser, site, i + 1, out));
    } catch (e) {
      results.push({ name: site.name, url: site.url, n: i + 1, error: String(e.message || e).slice(0, 300) });
    }
    console.log(JSON.stringify(results.at(-1), (k, v) => (k === "text" || k === "choices" ? undefined : v)));
  }
  // Grouped by section first, so the pick page reads "hero 2 4" where the number is the site.
  const manifest = SECTIONS.flatMap((section) =>
    results.flatMap((r) => (r.sections || []).filter((s) => s.section === section && s.file).map((s) => ({ group: section, n: r.n, file: s.file, caption: r.name, url: s.url }))),
  );
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(out, "copy.json"), JSON.stringify(results, null, 2));
  return results.every((r) => !r.error);
}

async function main() {
  const argv = process.argv.slice(2);
  const outlineAt = argv.indexOf("--outline");
  const outAt = argv.indexOf("--out");
  if (outlineAt !== -1 && argv[outlineAt + 1]) {
    await withDriver({ driver: "playwright" }, (browser) => outline(browser, argv[outlineAt + 1]));
    return;
  }
  if (!argv[0] || argv[0].startsWith("--") || outAt === -1 || !argv[outAt + 1]) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const ok = await withDriver({ driver: "playwright" }, (browser) => capture(browser, argv[0], argv[outAt + 1]));
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message || e);
  process.exitCode = 2;
});
