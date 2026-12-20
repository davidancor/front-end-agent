// The control sweep. It finds every visible link and button of one page by role, taps each one,
// taps it again, reloads, and taps it a third time. The run's one browser does it, after the walks,
// on the phone size and the first theme. A control that changed nothing on a tap is dead.
const fs = require("fs");
const path = require("path");
const { effectOf, verdictOf } = require("./ledger");
const { tapAndMeasure, settledFacts } = require("./steps");
const { controlsInPage, probeInPage, scrollToTarget, tapPoint } = require("./driver/locator");

const SWEEP_IDLE_MS = 1000;
const NAV_GRACE_MS = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Skip rules, tried in order. Submit controls are found on the page and covered controls on the screen.
const SKIPS = [
  [(c) => c.disabled, "disabled"],
  [(c) => c.target && c.target !== "_self", "opens another tab"],
  [(c) => c.download, "starts a download"],
  [(c) => /^(mailto|tel|sms):/i.test(c.href || ""), "leaves the browser"],
];

const skipReason = (control) => SKIPS.find(([applies]) => applies(control))?.[1] || null;
const withoutHash = (url) => url.split("#")[0];
const leftPage = (page, url) => withoutHash(page.url()) !== withoutHash(url);

function sweepUrl(experiences, base) {
  const paths = [...new Set(experiences.map(({ experience }) => experience.path))];
  if (paths.length !== 1) throw new Error(`--sweep covers one page, and these experiences walk ${paths.length}: ${paths.join(", ")}. Pass one experience or one stage.`);
  return new URL(paths[0], base).href;
}

async function withControl(page, control, fn) {
  const handle = await page.locate({ role: control.role, name: control.name, nth: control.nth }, { visible: true });
  if (!handle) return null;
  try {
    return await fn(handle);
  } finally {
    await handle.dispose().catch(() => {});
  }
}

// Why this control cannot be tapped fairly, or null.
const refusal = (page, control) => withControl(page, control, async (handle) => {
  if ((await page.evaluateOn(handle, probeInPage)).submit) return "submit";
  await page.evaluateOn(handle, scrollToTarget);
  return (await page.evaluateOn(handle, tapPoint)).reached ? null : "covered by another element";
});

// A tap that changed nothing may still start a slow navigation, so it gets one more look.
async function tapWithGrace(page, handle) {
  await page.evaluateOn(handle, scrollToTarget);
  const effect = await tapAndMeasure(page, handle);
  if (effect.changed.length) return effect;
  await sleep(NAV_GRACE_MS);
  const settled = await settledFacts(page);
  return effectOf(effect.before, settled.facts);
}

const tap = (page, control) => withControl(page, control, (handle) => tapWithGrace(page, handle));
const load = (page, url) => page.goto(url, { idleMs: SWEEP_IDLE_MS });

function rowOf(control, first, second, afterReload) {
  const taps = [first, second, afterReload].filter(Boolean);
  return { name: control.name, role: control.role, href: control.href, first, second, after_reload: afterReload, verdict: verdictOf(taps) };
}

function leftRow(control, first, page) {
  const left = { ...first, after: { ...first.after, url: page.url() }, changed: [...first.changed, "url"] };
  return rowOf(control, left, null, null);
}

async function tapThrice(page, url, control) {
  await load(page, url);
  const reason = skipReason(control) || (await refusal(page, control));
  if (reason) return { skipped: reason };
  const first = await tap(page, control);
  if (!first) return { skipped: "not visible when tapped" };
  if (leftPage(page, url)) return { row: leftRow(control, first, page) };
  const second = await tap(page, control);
  await (leftPage(page, url) ? load(page, url) : page.reload({ idleMs: SWEEP_IDLE_MS }));
  return { row: rowOf(control, first, second, await tap(page, control)) };
}

async function sweepControl(page, url, control) {
  try {
    return await tapThrice(page, url, control);
  } catch (e) {
    return { skipped: `error: ${String(e.message).split("\n")[0].slice(0, 200)}` };
  }
}

function refuseSignedInSweep(auth) {
  if (auth) throw new Error("--sweep is unavailable for signed-in capture.");
}

async function runSweep({ browser, url, size, theme, block, auth }) {
  refuseSignedInSweep(auth);
  await browser.clean(new URL(url).origin);
  const page = await browser.newPage({ viewport: size.viewport, theme, block });
  const sweep = { url, size: size.name, controls: [], skipped: [] };
  try {
    await load(page, url);
    for (const control of await page.evaluate(controlsInPage)) {
      const { row, skipped } = await sweepControl(page, url, control);
      if (row) sweep.controls.push(row);
      else sweep.skipped.push({ name: control.name, role: control.role, reason: skipped });
    }
  } finally {
    await page.close().catch(() => {});
  }
  return sweep;
}

function writeSweep(runDir, sweep) {
  fs.writeFileSync(path.join(runDir, "sweep.json"), JSON.stringify(sweep, null, 2) + "\n");
}

module.exports = { refuseSignedInSweep, runSweep, sweepUrl, writeSweep };
