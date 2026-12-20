// One walk: one experience at one size in one theme, on a fresh page of the run's one browser.
// A failure inside the walk ends only this walk. The entry keeps what the walk did and says where it stopped.
const fs = require("fs");
const path = require("path");
const { collectFacts, scratchFacts, IDLE_MS } = require("./facts");
const { AUTH_FAILURE } = require("./driver/auth");
const F = require("./page-facts");
const { execStep, shootFailure, makeContext } = require("./steps");
const { totalsOf, budgetOf } = require("./ledger");
const { pagePasses } = require("./passes");
const { landingCandidates, blurFirstScreen } = require("./blur");

const MAX_MESSAGE_CHARS = 1000;
const WINDOW_TEXT_CAP = 4000;
// A step opens a new window when under this share of the text lines it shows were on the window before.
const SAME_WINDOW_SHARE = 0.7;
const WINDOW_KINDS = new Set(["click", "type", "clear", "select", "press", "scroll", "shot"]);
// A screen that slides in is still moving when the step's own screenshot is taken. The window waits, then reads and shoots together.
const WINDOW_SETTLE_MS = 500;
const zeroCost = () => ({ clicks: 0, keys: 0, scroll_px: 0 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in the page. Helpers stay inside this function so evaluate does not close over Node.
function hideOutsidePinned() {
  function contentBlockInPage() {
    const drawn = (el) => {
      try { return !!el.checkVisibility({ visibilityProperty: true }); } catch { return false; }
    };
    const sized = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const hit = document.elementFromPoint(Math.min(Math.max(innerWidth / 2, 0), innerWidth - 1), Math.min(Math.max(innerHeight / 2, 0), innerHeight - 1));
    const dialog = hit && hit.closest("[role=dialog], dialog[open]");
    if (dialog && drawn(dialog)) return dialog;
    const root = document.querySelector("main") || document.body;
    const heading = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].find((el) => drawn(el) && sized(el));
    if (!heading) return root;
    let node = heading.parentElement;
    while (node && node !== document.documentElement) {
      const controls = node.querySelectorAll("button, [role=button], input:not([type=hidden]), select, textarea, a");
      for (const control of controls) {
        if (control !== heading && drawn(control) && sized(control)) return node;
      }
      node = node.parentElement;
    }
    return root;
  }

  function selectorOf(el) {
    if (el.id) return "#" + CSS.escape(el.id);
    const classes = [...(el.classList || [])].slice(0, 2).map((name) => "." + CSS.escape(name));
    return el.tagName.toLowerCase() + classes.join("");
  }

  const block = contentBlockInPage();
  const selectors = [];
  for (const el of document.querySelectorAll("*")) {
    const pos = getComputedStyle(el).position;
    if (pos !== "fixed" && pos !== "sticky") continue;
    if (block.contains(el) || el.contains(block)) continue;
    selectors.push(selectorOf(el));
  }
  const style = document.createElement("style");
  style.id = "fe-full-shot-hide";
  style.textContent = selectors.map((sel) => `${sel}{visibility:hidden !important}`).join("");
  document.head.appendChild(style);
  return selectors;
}

function showOutsidePinned() {
  const style = document.getElementById("fe-full-shot-hide");
  if (style) style.remove();
}

function sameWindow(before, after) {
  const seen = new Set(before.split("\n"));
  const lines = after.split("\n");
  return lines.filter((line) => seen.has(line)).length / lines.length >= SAME_WINDOW_SHARE;
}

// Records a window when the screen now shows mostly new text. Its cost is every step since the window before.
async function noteWindow(state, step, record) {
  for (const key of ["clicks", "keys", "scroll_px"]) state.pending[key] += record[key] || 0;
  await sleep(WINDOW_SETTLE_MS);
  const seen = await state.page.windowFacts(WINDOW_TEXT_CAP);
  const last = state.windows[state.windows.length - 1];
  if (last && sameWindow(last.text, seen.text)) return;
  const measured = await state.page.evaluate(F.windowLayout);
  const box = measured.box;
  delete measured.box;
  const n = state.windows.length + 1;
  const file = `window-${String(n).padStart(2, "0")}`;
  const shot = path.join(state.ctx.relDir, `${file}.png`);
  const fullShot = path.join(state.ctx.relDir, `${file}-full.png`);
  await state.page.screenshot(path.join(state.ctx.runDir, shot));
  let hidden = [];
  if (box && box.width > 0 && box.height > 0) {
    hidden = await state.page.evaluate(hideOutsidePinned);
    try {
      await state.page.screenshot(path.join(state.ctx.runDir, fullShot), { clip: box });
    } finally {
      await state.page.evaluate(showOutsidePinned);
    }
  }
  state.windows.push({ n, opened_by: step.id, window: step.window || null, ...seen, layout: measured, shot, full_shot: fullShot, full_shot_hidden: hidden, cost: state.pending });
  state.pending = zeroCost();
}

async function stepAndNote(state, step) {
  state.where = step.id;
  if (state.auth) await state.page.assertEvidence();
  const record = await execStep(state.ctx, step, {});
  if (state.auth) await state.page.assertEvidence();
  state.steps.push(record);
  if (WINDOW_KINDS.has(step.do) && !record.skipped) await noteWindow(state, step, record);
}

async function walkSteps({ browser, exp, size, theme, base, runDir, block, auth }, state) {
  const relDir = path.join(exp.name, `${size.name}-${theme}`);
  const url = new URL(exp.path, base).href;
  fs.mkdirSync(path.join(runDir, relDir), { recursive: true });
  await browser.clean(new URL(base).origin);
  state.page = await browser.newPage({ viewport: size.viewport, theme, block });
  state.ctx = makeContext({ page: state.page, size, exp, runDir, relDir });
  const shot = path.join(relDir, "first-paint.png");
  const loaded = await state.page.goto(url, { idleMs: IDLE_MS, paintShot: path.join(runDir, shot) });
  state.facts = await collectFacts({ browser, page: state.page, url, size, theme, block, runDir, relDir, paint: { ...loaded.paint, shot } });
  const leading = exp.steps.findIndex((s) => s.do !== "setup");
  const split = leading === -1 ? exp.steps.length : leading;
  for (const step of exp.steps.slice(0, split)) {
    state.where = step.id;
    if (auth) await state.page.assertEvidence();
    state.steps.push(await execStep(state.ctx, step, {}));
    if (auth) await state.page.assertEvidence();
  }
  state.where = "tab order and jump links";
  Object.assign(state.facts.page, await scratchFacts({ browser, url, size, theme, block }));
  state.where = "page passes";
  const passes = await pagePasses({ browser, url, size, theme, block });
  if (auth && Object.values(passes).some((pass) => pass?.error === AUTH_FAILURE)) throw new Error(AUTH_FAILURE);
  Object.assign(state.facts.page, passes);
  if (auth) await state.page.assertEvidence();
  state.where = "steps";
  await noteWindow(state, { id: "arrive", window: "landing" }, {});
  state.candidates = await landingCandidates(state.page, size);
  for (const step of exp.steps.slice(split)) await stepAndNote(state, step);
}

async function failureOf(state, e) {
  return {
    step: e.stepId || state.where,
    message: state.auth ? AUTH_FAILURE : String(e.message).slice(0, MAX_MESSAGE_CHARS),
    screenshot: !state.auth && state.ctx ? await shootFailure(state.ctx) : null,
  };
}

function entryOf({ exp, size, theme }, state) {
  const totals = totalsOf(state.steps, size.viewport);
  const entry = {
    name: exp.name,
    status: exp.status,
    goal: exp.goal,
    path: exp.path,
    site: exp.site || "ours",
    visitor: exp.visitor || null,
    flags: exp.flags || [],
    size: size.name,
    theme,
    viewport: { width: size.viewport.width, height: size.viewport.height },
    totals,
    steps: state.steps,
    expectations: state.ctx ? state.ctx.expectations : [],
    budget: budgetOf(exp.budget, totals),
    page: state.facts ? state.facts.page : {},
    axe: state.facts ? state.facts.axe : [],
    blocked_requests: state.page ? state.page.blockedCount() : 0,
    notes: state.ctx ? state.ctx.notes : [],
    windows: state.windows,
  };
  if (state.error) entry.error = state.error;
  return entry;
}

async function runWalk(walk) {
  const state = { auth: walk.auth, page: null, ctx: null, facts: null, steps: [], windows: [], pending: zeroCost(), where: "open", error: null, candidates: null };
  try {
    await walkSteps(walk, state);
  } catch (e) {
    state.error = await failureOf(state, e);
  } finally {
    if (state.page) await state.page.close().catch(() => {});
  }
  // The blur works from the landing screenshot, so it waits until the walk's page is closed.
  if (state.facts) {
    const landing = state.windows[0];
    state.facts.page.blur = await blurFirstScreen({ browser: walk.browser, size: walk.size, theme: walk.theme, runDir: walk.runDir, shot: landing && landing.shot, candidates: state.candidates });
  }
  return entryOf(walk, state);
}

module.exports = { runWalk };
