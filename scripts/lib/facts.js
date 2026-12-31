// Collects the page facts once per walk, right after load. Runs the in-page functions from
// page-facts.js, injects axe, converts the main content to markdown, walks the tab order, and measures the jump links.
const fs = require("fs");
const path = require("path");
const TurndownService = require("turndown");
const F = require("./page-facts");
const T = require("./token-facts");
const { TAP_MIN_PX } = require("./ledger");

const MARKDOWN_CAP = 20000;
const TAB_STOPS = 40;
const MAX_PRESSES = 120;
const MAX_SAME = 25;
const IDLE_MS = 3000;
const IFRAME_SETTLE_MS = 30;
const IFRAME_SETTLE_TRIES = 6;
// The whole-page fill share stops after this many screens.
const TOKEN_SCREENS = 30;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let axeSource = null;
let turndown = null;

function axeCode() {
  axeSource ||= fs.readFileSync(path.join(path.dirname(require.resolve("axe-core")), "axe.min.js"), "utf8");
  return axeSource;
}

function toMarkdown(html) {
  if (!turndown) {
    turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });
    turndown.remove(["script", "style", "noscript", "svg", "template"]);
  }
  return turndown.turndown(html);
}

// An iframe transition can briefly report an empty same-origin frame body or the previous
// frame while Chromium transfers focus across frames or processes, so poll briefly before moving on.
async function readTabStop(tab, headerPx, { hasIframes, fromFrame }) {
  let found = await tab.evaluate(F.describeFocus, headerPx);
  if (!hasIframes) return found;
  for (let attempt = 0; attempt < IFRAME_SETTLE_TRIES && (!found || (fromFrame && found.relation === "same")); attempt++) {
    await sleep(IFRAME_SETTLE_MS);
    found = await tab.evaluate(F.describeFocus, headerPx);
  }
  return found;
}

// The walk ends when focus comes back to the first stop (wrapped), returns to an earlier one (trapped),
// leaves the page, sits on one element (stuck), or fills the list (limit). Repeats alone never end it,
// because an iframe or a widget keeps one element active across several presses.
async function walkTabs(tab, headerPx) {
  const hasIframes = await tab.evaluate(() => document.querySelectorAll("iframe").length > 0);
  if (hasIframes) {
    await tab.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  const stops = [];
  let ended = "limit";
  let same = 0;
  let outside = 0;
  let fromFrame = false;
  for (let i = 0; i < MAX_PRESSES && stops.length < TAB_STOPS; i++) {
    await tab.press("Tab");
    const found = await readTabStop(tab, headerPx, { hasIframes, fromFrame });
    if (!found) {
      fromFrame = false;
      if (++outside === 2) {
        ended = "left page";
        break;
      }
      continue;
    }
    outside = 0;
    const { relation, in_frame: inFrame, ...stop } = found;
    fromFrame = Boolean(inFrame);
    if (relation === "same") {
      if (++same === MAX_SAME) {
        ended = "stuck";
        break;
      }
      continue;
    }
    same = 0;
    if (relation === "first" || relation === "seen") {
      ended = relation === "first" ? "wrapped" : "trapped";
      break;
    }
    stops.push(stop);
    if (stop.tag === "iframe") await sleep(IFRAME_SETTLE_MS);
  }
  return { stops, hidden_under_header: stops.filter((s) => s.hidden_under_header), ended };
}

// Tab presses and jumps move focus and scroll the page, so they run on a second page and never touch the walk.
// The second page shares the profile, so a consent choice or a sign-in from setup carries over to it.
// The jumps come last, because a jump moves the point where the next Tab press starts.
// The token read comes after both, with focus cleared. It scrolls through the page and puts it back at the top.
async function scratchFacts({ browser, url, size, theme, block }) {
  const tab = await browser.newPage({ viewport: size.viewport, theme, block });
  try {
    await tab.goto(url, { idleMs: IDLE_MS });
    const { header_px: headerPx } = await tab.evaluate(F.headerFacts);
    const focusable = await tab.evaluate(F.focusableCount);
    const tab_order = { ...(await walkTabs(tab, headerPx)), focusable };
    const jump_links = await tab.evaluate(F.jumpLinks, size.viewport);
    await tab.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
    const tokens = T.shapeRunnerFacts(await tab.evaluate(T.tokensInPage, { roles: T.ROLE_SELECTORS, cell: T.CELL_PX, screens: TOKEN_SCREENS }));
    return { tab_order, jump_links, tokens };
  } finally {
    await tab.close().catch(() => {});
  }
}

async function saveMarkdown(page, { runDir, relDir }) {
  const markdown = toMarkdown(await page.evaluate(F.mainHtml));
  const file = path.join(relDir, "content.md");
  fs.writeFileSync(path.join(runDir, file), markdown.slice(0, MARKDOWN_CAP));
  return { markdown_file: file, markdown_chars: markdown.length, markdown_truncated: markdown.length > MARKDOWN_CAP };
}

async function collectFacts(opts) {
  const { page, size } = opts;
  const facts = {
    ...(await page.evaluate(F.layoutFacts, size.viewport)),
    ...(await page.evaluate(F.textFacts)),
    small_taps: await page.evaluate(F.smallTaps, TAP_MIN_PX[size.name]),
    radii: await page.evaluate(F.radii),
    ...(await page.evaluate(F.headerFacts)),
    iframes: await page.evaluate(F.frames),
    charts: await page.evaluate(F.charts),
    control_labels: await page.evaluate(F.controlLabels),
    choices: await page.evaluate(F.choices),
    ad_like: await page.evaluate(F.adLook),
    ux_facts: await page.evaluate(F.uxFacts, size.viewport),
    ergonomics: await page.evaluate(F.ergonomicsFacts, { enforceTouch44: size.name === "phone", minGapPx: 8 }),
    first_paint: { ...opts.paint, ...(await page.evaluate(F.paintFacts)) },
  };
  Object.assign(facts, await saveMarkdown(page, opts));
  await page.evaluate(axeCode());
  return { page: facts, axe: await page.evaluate(F.runAxe) };
}

module.exports = { collectFacts, scratchFacts, toMarkdown, IDLE_MS };
