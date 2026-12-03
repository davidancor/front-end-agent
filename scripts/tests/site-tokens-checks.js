// Checks for site-tokens.js against fixture/site/tokens.html. Every expected number below comes from the CSS in that file.
// runAll makes the runs once. The checks only read what the runs wrote.
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const H = require("./harness");

const DRIVERS = ["playwright", "puppeteer"];
const PASSES = ["desktop-light", "desktop-dark", "phone-light", "phone-dark"];

// The fixture server answers an unknown path with an empty 404, which Chrome refuses to load at all.
// A site that answers 404 with a page is the case that needs the status check.
async function runMissing(out) {
  const server = http.createServer((req, res) => {
    res.statusCode = 404;
    res.setHeader("content-type", "text/html");
    res.end("<h1>Not found</h1>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await H.runScript("site-tokens.js", [`http://127.0.0.1:${server.address().port}/gone`, "--out", out, "--driver", "playwright"]);
  } finally {
    server.close();
  }
}

async function runAll({ base, work }) {
  const runs = {};
  const tmp = (name) => fs.mkdtempSync(path.join(work, `tokens-${name}-`));
  for (const driver of DRIVERS) {
    const out = tmp(driver);
    runs[driver] = await H.runScript("site-tokens.js", [`${base}/tokens.html`, "--out", out, "--driver", driver]);
    runs[driver].out = out;
  }
  runs.missing = await runMissing(tmp("missing"));
  runs.usage = await H.runScript("site-tokens.js", []);
  return runs;
}

function lineOf(run) {
  const lines = run.stdout.trim().split("\n").filter(Boolean);
  assert.strictEqual(lines.length, 1, `stdout holds ${lines.length} lines, expected one JSON line`);
  return JSON.parse(lines[0]);
}

function read(run) {
  assert.strictEqual(run.code, 0, `exit code, stderr: ${run.stderr.trim().slice(0, 300)}`);
  assert.strictEqual(lineOf(run).ok, true);
  return JSON.parse(fs.readFileSync(path.join(run.out, "site-tokens.json"), "utf8"));
}

const byValue = (list, key = "value") => Object.fromEntries(list.map((row) => [row[key], row]));

function verifyFiles(run, driver) {
  const tokens = read(run);
  assert.deepStrictEqual(Object.keys(tokens.passes), PASSES, "two sizes by two themes");
  assert.strictEqual(tokens.driver.tool, driver);
  assert.deepStrictEqual(tokens.sizes, { phone: 375, desktop: 1280 });
  assert.strictEqual(tokens.status, 200);
  for (const file of [...PASSES.map((p) => `viewport-${p}.png`), "page.md", "site-tokens.json"]) {
    assert.ok(fs.statSync(path.join(run.out, file)).size > 0, `${file} written`);
  }
  assert.deepStrictEqual(lineOf(run).shots, PASSES.map((p) => `viewport-${p}.png`));
  const png = fs.readFileSync(path.join(run.out, "viewport-phone-dark.png"));
  assert.strictEqual(png.readUInt32BE(16), 750, "the phone shot is 375 px at 2x");
  const markdown = fs.readFileSync(path.join(run.out, "page.md"), "utf8");
  assert.ok(markdown.includes("# Tokens fixture heading") && markdown.includes("First paragraph of body text."), "page.md holds the page words");
  assert.ok(!markdown.includes("--brand"), "page.md holds no CSS");
}

function verifyColors(run) {
  const { passes } = read(run);
  const light = passes["desktop-light"];
  assert.deepStrictEqual(
    light.colors.map((c) => [c.value, c.count, c.role]),
    [["#1f2933", 13, "text"], ["#ffffff", 7, "background"], ["#0a6cff", 4, "background"], ["#999999", 3, "border"], ["#f4f1ea", 1, "background"]],
    "ranked by element count, with the role each colour mostly plays",
  );
  const colors = byValue(light.colors);
  assert.deepStrictEqual(colors["#ffffff"].roles, { text: 2, background: 5, border: 0 }, "white is button text and the card and field fill");
  assert.deepStrictEqual(colors["#0a6cff"].roles, { text: 0, background: 2, border: 2 }, "the brand blue fills two buttons and borders two cards");
  const first = light.first_screen;
  assert.strictEqual(first.unmeasured_share, 0, "nothing on the fixture is an image");
  assert.deepStrictEqual(first.fills.map((f) => f.value), ["#f4f1ea", "#ffffff", "#0a6cff"], "the page background fills most of the first screen, then the cards, then the buttons");
  assert.ok(first.fills[0].share > 0.7 && first.fills[1].share > 0.1, `shares: ${JSON.stringify(first.fills)}`);
  assert.ok(Math.abs(first.fills.reduce((sum, f) => sum + f.share, 0) - 1) < 0.01, "the shares add up to the whole first screen");
  assert.strictEqual(colors["#f4f1ea"].first_screen_share, first.fills[0].share, "the colour row carries its share");
  const dark = passes["desktop-dark"];
  assert.deepStrictEqual(dark.colors[0].value, "#f4f1ea", "dark theme swaps the ink colour");
  assert.deepStrictEqual(dark.first_screen.fills.map((f) => f.value), ["#14110d", "#221d16", "#0a6cff"], "dark theme swaps the fills");
}

function style(pass, role) {
  return pass.typography[role].styles[0];
}

function verifyFonts(run) {
  const { passes } = read(run);
  const pass = passes["desktop-light"];
  const sizes = Object.fromEntries(["h1", "h2", "h3", "h5", "p", "button", "input", "label", "small"].map((r) => [r, style(pass, r).fontSize]));
  assert.deepStrictEqual(sizes, { h1: "48px", h2: "32px", h3: "24px", h5: "18px", p: "16px", button: "14px", input: "15px", label: "13px", small: "12px" });
  assert.deepStrictEqual([pass.typography.h4.count, pass.typography.h6.count], [0, 0], "a level the page lacks has count 0");
  assert.strictEqual(style(pass, "h1").fontWeight, "700");
  assert.strictEqual(style(pass, "button").fontWeight, "600");
  assert.strictEqual(style(pass, "h1").lineHeight, "57.6px");
  assert.strictEqual(style(pass, "h1").line_height_ratio, 1.2);
  assert.strictEqual(style(pass, "p").line_height_ratio, 1.5);
  assert.ok(style(pass, "h1").fontFamily.startsWith('"Helvetica Neue"'), style(pass, "h1").fontFamily);
  assert.strictEqual(style(pass, "p").fontFamily, "Georgia, serif");
  assert.strictEqual(pass.typography.input.count, 3, "two text fields and a select");
  assert.deepStrictEqual(pass.typography.input.styles.map((s) => s.count), [2, 1], "the select keeps its own line height, so it is its own style");
  assert.strictEqual(pass.typography.input.styles[1].line_height_ratio, null, "a line height of normal has no ratio");
  assert.deepStrictEqual(
    pass.font_families.map((f) => [f.family, f.count]),
    [["Arial", 6], ["Helvetica Neue", 4], ["Menlo", 3], ["Georgia", 2]],
  );
  assert.deepStrictEqual(
    pass.type_steps,
    [
      { from: "h1", to: "h2", from_px: 48, to_px: 32, ratio: 1.5, levels_apart: 1 },
      { from: "h2", to: "h3", from_px: 32, to_px: 24, ratio: 1.333, levels_apart: 1 },
      { from: "h3", to: "h5", from_px: 24, to_px: 18, ratio: 1.333, levels_apart: 2 },
    ],
    "ratios between the heading levels the page has",
  );
  const phone = passes["phone-light"];
  assert.strictEqual(style(phone, "h1").fontSize, "32px", "the phone pass reads the phone media query");
  assert.strictEqual(phone.type_steps[0].ratio, 1);
}

function verifyShapes(run) {
  const { passes } = read(run);
  const light = passes["desktop-light"];
  assert.deepStrictEqual(
    light.rounded.map((r) => [r.value, r.count]),
    [["4px", 3], ["12px", 2], ["8px", 2]],
    "radii by count",
  );
  assert.deepStrictEqual(byValue(light.rounded)["4px"].tags.sort(), ["input", "select"]);
  const { margin, padding, gap, all } = light.spacing;
  assert.deepStrictEqual(margin.map((m) => [m.value, m.count]), [["40px", 2]], "only the card margins count, the auto margins of main do not");
  assert.deepStrictEqual(padding.map((p) => [p.value, p.px, p.count]), [["8px", 8, 12], ["24px", 24, 12], ["12px", 12, 4]]);
  assert.deepStrictEqual(gap.map((g) => [g.value, g.count]), [["16px", 2]], "one flex row has a row gap and a column gap");
  assert.deepStrictEqual(all.map((a) => [a.value, a.count]), [["8px", 12], ["24px", 12], ["12px", 4], ["16px", 2], ["40px", 2]]);
  const expected = { "--brand": "#0a6cff", "--surface": "#f4f1ea", "--card": "#ffffff", "--ink": "#1f2933", "--radius-card": "12px", "--space-card": "24px" };
  assert.deepStrictEqual(light.root_variables, expected, "every :root variable with its computed value");
  assert.deepStrictEqual(passes["desktop-dark"].root_variables, { ...expected, "--surface": "#14110d", "--card": "#221d16", "--ink": "#f4f1ea" }, "the dark pass reads the dark values");
  assert.strictEqual(light.unreadable_stylesheets, 0);
}

function verifyBothDrivers(runs) {
  const [a, b] = DRIVERS.map((d) => read(runs[d]).passes);
  PASSES.forEach((p) => assert.deepStrictEqual(a[p], b[p], `${p} differs between the drivers`));
}

function verifyErrors({ missing, usage }) {
  assert.strictEqual(missing.code, 2, "an HTTP error status exits 2");
  const line = lineOf(missing);
  assert.strictEqual(line.ok, false);
  assert.ok(line.error.includes("HTTP 404"), `the message names the status: ${line.error}`);
  assert.strictEqual(usage.code, 2, "no arguments exits 2");
  assert.ok(usage.stderr.includes("usage:"), usage.stderr);
  assert.strictEqual(lineOf(usage).ok, false);
}

function checks(runs) {
  const list = [];
  for (const driver of DRIVERS) {
    list.push([`site-tokens.js writes the json, page.md, and four viewport shots [${driver}]`, () => verifyFiles(runs[driver], driver)]);
    list.push([`site-tokens.js ranks colours by element count with roles and first-screen share [${driver}]`, () => verifyColors(runs[driver])]);
    list.push([`site-tokens.js reads fonts by role, line heights, and heading ratios [${driver}]`, () => verifyFonts(runs[driver])]);
    list.push([`site-tokens.js reads radii, spacing, and every :root variable [${driver}]`, () => verifyShapes(runs[driver])]);
  }
  list.push(["site-tokens.js reads the same values on both drivers", () => verifyBothDrivers(runs)]);
  list.push(["site-tokens.js exits 2 on an HTTP error and on missing arguments, with one JSON line", () => verifyErrors(runs)]);
  return list;
}

module.exports = { runAll, checks };
