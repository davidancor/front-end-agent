// The zoom, forced colors, and reduced motion passes, run once per walk (one experience, one size, one
// theme). They write page.zoom, page.forced_colors, and page.reduced_motion. Every pass runs on its own
// scratch page, so the walk's page keeps its scroll, focus, and state. A pass that fails records its
// message in its own field and never ends the walk, so no verdict, flag, or ledger field changes.
const P = require("./pass-facts");
const { IDLE_MS } = require("./facts");

const ZOOM_LEVELS = [200, 400];
// WCAG 1.4.10 asks for reflow down to 320 CSS pixels, which is 1280 pixels at 400 percent. A narrower
// viewport is not asked for, so a 375 px phone is held at 320. Both levels then run at about 117 percent,
// and the entry says floored and gives applied_percent, so no finding cites a zoom that did not run.
const REFLOW_FLOOR_PX = 320;

async function attempt(fn) {
  try {
    return await fn();
  } catch (e) {
    return { error: String(e && e.message ? e.message : e).slice(0, 300) };
  }
}

async function onScratch({ browser, url, size, theme, block, reducedMotion }, fn) {
  const tab = await browser.newPage({ viewport: size.viewport, theme, block, reducedMotion });
  try {
    await tab.goto(url, { idleMs: IDLE_MS });
    return await fn(tab);
  } finally {
    await tab.close().catch(() => {});
  }
}

// Zoom is the browser's own: the CSS viewport gets narrower and the pixel ratio rises by the same factor,
// so media queries, vw units, and wrapping all see what a visitor who pressed Ctrl and plus would see.
// CSS zoom on the root would leave the viewport width alone and never fire a breakpoint.
async function zoomPass(tab, size) {
  const v = size.viewport;
  const view = { width: v.width, height: v.height };
  await tab.evaluate(P.zoomProbe, { op: "base", viewport: view });
  const levels = [];
  for (const level of ZOOM_LEVELS) {
    const factor = Math.max(1, Math.min(level / 100, v.width / REFLOW_FLOOR_PX));
    const css = { width: Math.round(v.width / factor), height: Math.round(v.height / factor) };
    await tab.setViewport({ width: css.width, height: css.height, scale: v.scale * factor, mobile: v.mobile });
    await tab.evaluate(P.settleInPage);
    levels.push({ level, applied_percent: Math.round(factor * 100), viewport_css: css, floored: factor < level / 100, ...(await tab.evaluate(P.zoomProbe, { op: "read", viewport: css })) });
  }
  return levels;
}

async function forcedPass(tab) {
  await tab.evaluate(P.forcedProbe, { op: "before" });
  try {
    await tab.forceColors(true);
  } catch (e) {
    return { unsupported: `this driver cannot emulate forced colors: ${String(e.message || e).slice(0, 200)}` };
  }
  if (!(await tab.evaluate(() => matchMedia("(forced-colors: active)").matches))) return { unsupported: "this driver accepted the call and forced colors did not turn on" };
  await tab.evaluate(P.settleInPage);
  const after = await tab.evaluate(P.forcedProbe, { op: "after" });
  await tab.forceColors(false);
  return { emulated: true, ...after };
}

// The normal page also counts what runs without the preference, so a reader sees whether the page changed.
async function normalPage(opts, size) {
  const result = await attempt(() => onScratch(opts, async (tab) => ({
    normal_running: await tab.evaluate(P.runningCount).catch(() => null),
    forced_colors: await attempt(() => forcedPass(tab)),
    zoom: await attempt(() => zoomPass(tab, size)),
  })));
  return result.error ? { normal_running: null, forced_colors: result, zoom: result } : result;
}

// Reduced motion has to hold from the first request: a script that reads the preference when it starts
// never hears about a change made later. So this page opens with it and nothing else changes on it.
async function reducedPage(opts) {
  const result = await attempt(() => onScratch({ ...opts, reducedMotion: true }, (tab) => tab.evaluate(P.motionProbe)));
  if (result.error) return result;
  const { media_reduce: emulated, ...rest } = result;
  return { emulated, ...rest };
}

// The two pages open together. Neither touches the walk's page.
async function pagePasses({ browser, url, size, theme, block }) {
  const opts = { browser, url, size, theme, block };
  const [normal, reduced] = await Promise.all([normalPage(opts, size), reducedPage(opts)]);
  const { emulated, ...rest } = reduced;
  return {
    zoom: normal.zoom,
    forced_colors: normal.forced_colors,
    reduced_motion: reduced.error ? reduced : { emulated, normal_running: normal.normal_running, ...rest },
  };
}

module.exports = { pagePasses, forcedPass, attempt };
