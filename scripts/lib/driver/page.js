// The page interface both adapters expose. The calls that differ between Playwright and Puppeteer
// come in as hooks: waitIdle(page, ms), select(handle, value), setViewport(viewport), forceColors(on),
// and an optional screenshot(path, fullPage, clip).
const fs = require("fs");
const { AUTH_FAILURE, assertTarget, restoreForNavigation } = require("./auth");
const L = require("./locator");
const F = require("../page-facts");

const PAINT_POLL_MS = 20;
const PAINT_CAP_MS = 3000;
const AUTH_EVIDENCE_CAP_MS = 10000;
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
  let loadEndedAt = 0;
  loading.then(() => { done = true; loadEndedAt = Date.now(); }, () => { done = true; loadEndedAt = Date.now(); });
  const read = () => page.evaluate(F.paintProbe).catch(() => null);
  while (!done && Date.now() - t0 < PAINT_CAP_MS && paintState(await read()) === "blank") await sleep(PAINT_POLL_MS);
  if (done) await loading;
  const shotStart = Date.now();
  await shootOnceAllowed(shoot, t0);
  const shotEnd = Date.now();
  const at = await read();
  const capture_after_load_ms = loadEndedAt ? Math.max(0, shotEnd - Math.max(shotStart, loadEndedAt)) : 0;
  return { shot_ms: Date.now() - t0, state: paintState(at), url: at ? at.url : null, capture_after_load_ms };
}

function wrapPage(page, events, hooks) {
  const tabs = [page];
  const tabId = () => tabs.indexOf(page);
  let popupCount = 0;
  let prepared = 0;
  function listenForPopups(raw) {
    raw.on?.("popup", (popup) => {
      if (!popup) return;
      popupCount++;
      tabs.push(popup);
      if (!hooks.auth) listenCommon(popup, events, () => tabs.indexOf(popup));
      listenForPopups(popup);
    });
  }
  listenForPopups(page);

  async function documentProof() {
    if (hooks.auth && popupCount) throw new Error(AUTH_FAILURE);
    return {
      ...(await page.evaluate(() => {
        const entry = performance.getEntriesByType("navigation")[0];
        return {
          url: location.href, document: performance.timeOrigin, documentUrl: entry?.name,
          status: entry?.responseStatus || null,
          loaded: document.readyState === "complete",
          resourceFailures: performance.getEntriesByType("resource")
            .filter((resource) => resource.responseStatus >= 400)
            .map((resource) => ({ status: resource.responseStatus, url: resource.name })),
        };
      })),
      tab: tabId(),
      popupCount,
      response: events.lastDocument(tabId()),
    };
  }
  const idle = (ms) => (ms ? hooks.waitIdle(page, ms).catch(() => {}) : null);
  async function screenshot(file, { fullPage = false, clip = null } = {}) {
    if (auth) await assertEvidence();
    const path = auth ? undefined : file;
    const png = hooks.screenshot
      ? await hooks.screenshot(page, path, fullPage, clip)
      : await page.screenshot(clip ? { path, clip } : { path, fullPage });
    if (auth) {
      await assertEvidence();
      fs.writeFileSync(file, png);
    }
  }
  const { auth, cdp } = hooks;
  const goto = (url, { timeout = 60000 } = {}) => page.goto(url, { waitUntil: auth ? "domcontentloaded" : "load", timeout });

  async function assertEvidence(wait = false, capMs = AUTH_EVIDENCE_CAP_MS) {
    if (!auth) return;
    if (popupCount) throw new Error(AUTH_FAILURE);
    // Between two listed pages the marker is gone for a moment, so a walk that moves always waits for it.
    const patient = wait || auth.pathnames.length > 1;
    const deadline = Date.now() + (patient ? capMs : 0);
    do {
      assertTarget(auth, page.url());
      const proved = await page.evaluate(({ pathnames, selector }) => {
        return pathnames.includes(location.pathname) && Boolean(document.querySelector(selector)?.checkVisibility({
          visibilityProperty: true, opacityProperty: true,
        }));
      }, { pathnames: auth.pathnames, selector: auth.selector }).catch(() => false);
      if (proved) {
        assertTarget(auth, page.url());
        return;
      }
      if (patient) await sleep(PAINT_POLL_MS);
    } while (Date.now() < deadline);
    throw new Error(AUTH_FAILURE);
  }

  async function authenticatedNavigation(target, navigate, { idleMs = 0, paintShot = null, waitReady = true, authTimeoutMs = AUTH_EVIDENCE_CAP_MS } = {}) {
    assertTarget(auth, target);
    const started = Date.now();
    try {
      const res = await restoreForNavigation(cdp, auth, () => checkedNavigation(page, navigate));
      // The protected marker must be visible before readiness and the first screenshot.
      // Route readiness waits when requested (skipped for -loading walks) and stops the TTI clock before screenshot capture.
      await assertEvidence(true, authTimeoutMs);
      if (waitReady && idleMs > 0) {
        await idle(idleMs);
        await assertEvidence(false);
      }
      const tti_ms = Math.max(0, Math.round(Date.now() - started));
      const paint = paintShot && await page.evaluate(F.paintProbe);
      if (paintShot) await screenshot(paintShot);
      return {
        status: res ? res.status() : null,
        url: page.url(),
        tti_ms,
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
  async function loaded(loading, { idleMs = 0, paintShot = null, waitReady = true } = {}) {
    const started = Date.now();
    const rawPaint = paintShot && await shootAtFirstPaint(page, loading, () => screenshot(paintShot)).catch(async (error) => {
      await loading;
      throw error;
    });
    const res = await loading;
    if (waitReady && idleMs > 0) await idle(idleMs);
    const captureExtra = rawPaint ? rawPaint.capture_after_load_ms : 0;
    const tti_ms = Math.max(0, Math.round(Date.now() - started - captureExtra));
    const paint = rawPaint ? { shot: paintShot, shot_ms: rawPaint.shot_ms, state: rawPaint.state, url: rawPaint.url } : null;
    return { status: res ? res.status() : null, url: page.url(), tti_ms, ...(paint && { paint }) };
  }
  return {
    goto: (url, options) => open(url, options, true),
    gotoAllowingHttpErrors: (url, options) => open(url, options, false),
    assertEvidence,
    documentProof,
    async followPopup(before) {
      if (popupCount === before.popupCount) return;
      if (auth) throw new Error(AUTH_FAILURE);
      if (popupCount !== before.popupCount + 1) throw new Error("Ambiguous navigation opened multiple tabs");
      page = tabs.at(-1);
      if (prepared !== popupCount) {
        await hooks.preparePopup?.(page);
        prepared = popupCount;
      }
    },
    async reload({ idleMs = 0, timeout = 60000, preserveSession = false } = {}) {
      if (auth && !preserveSession) return authenticatedNavigation(page.url(), () => page.reload({ waitUntil: "domcontentloaded", timeout }));
      if (auth) await assertEvidence();
      await checkedNavigation(page, () => page.reload({ waitUntil: "load", timeout }));
      await idle(idleMs);
      if (auth) await assertEvidence(true);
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
    close: hooks.close || (() => Promise.all(tabs.filter((tab) => !tab.isClosed?.()).map((tab) => tab.close()))),
  };
}

function listenCommon(page, events, tabId = () => 0) {
  page.on("console", (m) => m.type() === "error" && events.consoleError(m.text(), m.location().url));
  page.on("pageerror", (e) => events.consoleError(e.message || String(e), null));
  page.on("requestfailed", (r) => events.requestFailed(`${r.method()} ${r.url()} ${r.failure()?.errorText || ""}`.trim(), r.url()));
  page.on("response", (r) => {
    events.badResponse(r.status(), r.url());
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) {
      events.documentResponse(tabId(), r.status(), r.url());
    }
  });
}

// Wipes cookies, storage, and cache so the next walk starts as a first visit.
async function cleanData(cdp, origin) {
  await cdp.send("Network.clearBrowserCookies");
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await cdp.detach();
}

module.exports = { wrapPage, listenCommon, cleanData, AUTH_EVIDENCE_CAP_MS };
