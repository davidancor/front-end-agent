// The page interface both adapters expose. The calls that differ between Playwright and Puppeteer
// come in as hooks: waitIdle(page, ms), select(handle, value), setViewport(viewport), forceColors(on),
// and an optional screenshot(path, fullPage, clip).
const fs = require("fs");
const { AUTH_FAILURE, assertTarget, restoreForNavigation } = require("./auth");
const L = require("./locator");
const F = require("../page-facts");

const PAINT_POLL_MS = 20;
const PAINT_CAP_MS = 3000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A skeleton paints before it has text, so first paint with no contentful paint is paint-only.
function paintState(seen) {
  if (!seen || seen.url === "about:blank" || seen.fp_ms === null) return "blank";
  if (seen.fcp_ms === null) return "paint-only";
  return "content";
}

async function checkedNavigation(page, navigate) {
  let response;
  let failure;
  // Chrome can reject a navigation after receiving an HTTP error with an empty body.
  const remember = (res) => {
    if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) response = res;
  };
  page.on("response", remember);
  try {
    response = await navigate();
  } catch (error) {
    failure = error;
  } finally {
    page.off("response", remember);
  }
  if (response?.status() >= 400) throw new Error(`HTTP ${response.status()} loading ${response.url()}`);
  if (failure) throw failure;
  return response;
}

// Chromium refuses a capture for some milliseconds after a fast load, so the shot is asked for again.
async function shootOnceAllowed(shoot, t0) {
  for (;;) {
    try {
      return await shoot();
    } catch (error) {
      if (Date.now() - t0 > PAINT_CAP_MS) throw error;
      await sleep(PAINT_POLL_MS);
    }
  }
}

// Load hides the first paint, so the shot is taken while navigation is still running.
async function shootAtFirstPaint(page, loading, shoot) {
  const t0 = Date.now();
  let done = false;
  loading.then(() => { done = true; }, () => { done = true; });
  const read = () => page.evaluate(F.paintProbe).catch(() => null);
  while (!done && Date.now() - t0 < PAINT_CAP_MS && paintState(await read()) === "blank") await sleep(PAINT_POLL_MS);
  if (done) await loading;
  await shootOnceAllowed(shoot, t0);
  const at = await read();
  return { shot_ms: Date.now() - t0, state: paintState(at), url: at ? at.url : null };
}

function wrapPage(page, events, hooks) {
  const idle = (ms) => (ms ? hooks.waitIdle(page, ms).catch(() => {}) : null);
  async function screenshot(file, { fullPage = false, clip = null } = {}) {
    if (auth) await assertEvidence();
    const path = auth ? undefined : file;
    const png = hooks.screenshot
      ? await hooks.screenshot(path, fullPage, clip)
      : await page.screenshot(clip ? { path, clip } : { path, fullPage });
    if (auth) {
      await assertEvidence();
      fs.writeFileSync(file, png);
    }
  }
  const { auth, cdp } = hooks;
  const goto = (url, { timeout = 60000 } = {}) => page.goto(url, { waitUntil: auth ? "domcontentloaded" : "load", timeout });

  async function assertEvidence(wait = false) {
    if (!auth) return;
    const deadline = Date.now() + (wait ? PAINT_CAP_MS : 0);
    do {
      assertTarget(auth, page.url());
      const proved = await page.evaluate(({ pathname, selector }) => {
        return location.pathname === pathname && Boolean(document.querySelector(selector)?.checkVisibility({
          visibilityProperty: true, opacityProperty: true,
        }));
      }, { pathname: auth.pathname, selector: auth.selector }).catch(() => false);
      if (proved) {
        assertTarget(auth, page.url());
        return;
      }
      if (wait) await sleep(PAINT_POLL_MS);
    } while (Date.now() < deadline);
    throw new Error(AUTH_FAILURE);
  }

  async function authenticatedNavigation(target, navigate, { paintShot } = {}) {
    assertTarget(auth, target);
    const started = Date.now();
    try {
      const res = await restoreForNavigation(cdp, auth, () => checkedNavigation(page, navigate));
      // The protected marker must be present before the first screenshot. Waiting for idle can miss loading states.
      await assertEvidence(true);
      const paint = paintShot && await page.evaluate(F.paintProbe);
      if (paintShot) await screenshot(paintShot);
      return {
        status: res ? res.status() : null,
        url: page.url(),
        ...(paint && { paint: { shot: paintShot, shot_ms: Date.now() - started, state: paintState(paint), url: paint.url } }),
      };
    } catch {
      throw new Error(AUTH_FAILURE);
    }
  }

  const open = (url, options, checked) => {
    const navigate = () => goto(url, options);
    if (auth) return authenticatedNavigation(url, navigate, options);
    return loaded(checked ? checkedNavigation(page, navigate) : navigate(), options);
  };
  async function loaded(loading, { idleMs = 0, paintShot = null } = {}) {
    const paint = paintShot && await shootAtFirstPaint(page, loading, () => screenshot(paintShot)).catch(async (error) => {
      await loading;
      throw error;
    });
    const res = await loading;
    await idle(idleMs);
    return { status: res ? res.status() : null, url: page.url(), ...(paint && { paint: { shot: paintShot, ...paint } }) };
  }
  return {
    goto: (url, options) => open(url, options, true),
    gotoAllowingHttpErrors: (url, options) => open(url, options, false),
    assertEvidence,
    async reload({ idleMs = 0, timeout = 60000 } = {}) {
      if (auth) return authenticatedNavigation(page.url(), () => page.reload({ waitUntil: "domcontentloaded", timeout }));
      await checkedNavigation(page, () => page.reload({ waitUntil: "load", timeout }));
      await idle(idleMs);
    },
    async locate(target, { visible = false } = {}) {
      const handle = await page.evaluateHandle(L.findInPage, { target, visible });
      let el;
      try {
        el = handle.asElement();
        return el;
      } finally {
        if (!el) await handle.dispose();
      }
    },
    async click(handle) {
      const { x, y } = await handle.evaluate(L.tapPoint);
      await page.mouse.click(x, y);
    },
    type: (text) => page.keyboard.type(text),
    async clear(handle) {
      await handle.evaluate(L.focusAndSelect);
      await page.keyboard.press("Backspace");
    },
    select: (handle, value) => hooks.select(handle, value),
    setViewport: (viewport) => hooks.setViewport(viewport),
    forceColors: (on) => hooks.forceColors(on),
    press: (key) => page.keyboard.press(key),
    scroll: (px) => page.evaluate(L.scrollPage, px),
    effectFacts: () => page.evaluate(L.effectInPage),
    windowFacts: (cap) => page.evaluate(L.windowInPage, cap),
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    evaluateOn: (handle, fn, arg) => handle.evaluate(fn, arg),
    screenshot,
    url: () => page.url(),
    drain: events.drain,
    blockedCount: events.blockedCount,
    close: hooks.close || (() => page.close()),
  };
}

function listenCommon(page, events) {
  page.on("console", (m) => m.type() === "error" && events.consoleError(m.text(), m.location().url));
  page.on("pageerror", (e) => events.consoleError(e.message || String(e), null));
  page.on("requestfailed", (r) => events.requestFailed(`${r.method()} ${r.url()} ${r.failure()?.errorText || ""}`.trim(), r.url()));
  page.on("response", (r) => events.badResponse(r.status(), r.url()));
}

// Wipes cookies, storage, and cache so the next walk starts as a first visit.
async function cleanData(cdp, origin) {
  await cdp.send("Network.clearBrowserCookies");
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await cdp.detach();
}

module.exports = { wrapPage, listenCommon, cleanData };
