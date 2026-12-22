// Playwright adapter. Takes the chromium launcher from playwright or playwright-core.
const fs = require("fs");
const { guardRequests } = require("./auth");
const { createEvents } = require("./events");
const { wrapPage, listenCommon, cleanData } = require("./page");

const hooks = {
  waitIdle: (page, ms) => page.waitForLoadState("networkidle", { timeout: ms }),
  select: (handle, value) => handle.selectOption({ value }),
};

// Playwright's own screenshot resets the scale to 1 when the context has no viewport, so pages are
// captured through the protocol, as Puppeteer does underneath. A clip is in page pixels from the top of the document.
async function capture(cdp, path, fullPage, clip) {
  const params = { format: "png", captureBeyondViewport: fullPage || Boolean(clip) };
  if (clip) params.clip = { ...clip, scale: 1 };
  else if (fullPage) {
    const { cssContentSize: size } = await cdp.send("Page.getLayoutMetrics");
    params.clip = { x: 0, y: 0, width: size.width, height: size.height, scale: 1 };
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  const png = Buffer.from(data, "base64");
  if (path) fs.writeFileSync(path, png);
  return png;
}

// Playwright fixes mobile mode and scale when a context opens, and one launch must serve a phone and a
// desktop. So the context opens without a viewport and each page sets its own through the protocol,
// the way Puppeteer's setViewport does. The override lives as long as the session, so the page keeps it.
async function emulateDevice(cdp, v) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: v.scale, mobile: v.mobile });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: v.mobile });
}

async function launch(chromium, { executablePath, userDataDir, args, auth }) {
  const options = { executablePath, headless: true, args };
  const browser = auth ? await chromium.launch(options) : null;
  const shared = auth ? null : await chromium.launchPersistentContext(userDataDir, { ...options, viewport: null });
  const home = shared && (shared.pages()[0] || await shared.newPage());
  return {
    // reducedMotion opens the page as a visitor who set that preference, so it holds from the first request.
    async newPage({ viewport, theme, block, reducedMotion = false }) {
      const context = shared || await browser.newContext({ viewport: null, serviceWorkers: "block" });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await emulateDevice(cdp, viewport);
      await page.emulateMedia({ colorScheme: theme, ...(reducedMotion ? { reducedMotion: "reduce" } : {}) });
      const events = createEvents(block);
      if (auth) await guardRequests(cdp, auth, events);
      else listenCommon(page, events);
      if (!auth && block) {
        await page.route("**/*", (route) => {
          if (!block(route.request().url())) return route.continue();
          events.countBlocked();
          return route.abort("blockedbyclient");
        });
      }
      return wrapPage(page, events, {
        ...hooks, auth, cdp,
        close: auth ? () => context.close() : null,
        preparePopup: async (popup) => {
          await emulateDevice(await context.newCDPSession(popup), viewport);
          await popup.emulateMedia({ colorScheme: theme });
        },
        screenshot: async (target, path, fullPage, clip) => {
          if (target === page) return capture(cdp, path, fullPage, clip);
          const session = await context.newCDPSession(target);
          try {
            return await capture(session, path, fullPage, clip);
          } finally {
            await session.detach();
          }
        },
        setViewport: (v) => emulateDevice(cdp, v),
        forceColors: (on) => page.emulateMedia({ forcedColors: on ? "active" : "none" }),
      });
    },
    async clean(origin) {
      if (shared) await cleanData(await shared.newCDPSession(home), origin);
    },
    close: () => (shared || browser).close(),
  };
}

module.exports = (chromium) => {
  const adapter = { tool: "playwright", launches: 0, launch: (opts) => {
    adapter.launches += 1;
    return launch(chromium, opts);
  } };
  return adapter;
};
