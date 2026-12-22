// Puppeteer adapter. Takes the puppeteer or puppeteer-core module.
const { guardRequests } = require("./auth");
const { createEvents } = require("./events");
const { wrapPage, listenCommon, cleanData } = require("./page");

const hooks = {
  waitIdle: (page, ms) => page.waitForNetworkIdle({ idleTime: 500, timeout: ms }),
  select: (handle, value) => handle.select(value),
};

async function launch(puppeteer, { executablePath, userDataDir, args, auth }) {
  const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir, args });
  const home = auth ? null : (await browser.pages())[0] || (await browser.newPage());
  return {
    // reducedMotion opens the page as a visitor who set that preference, so it holds from the first request.
    async newPage({ viewport, theme, block, reducedMotion = false }) {
      const context = auth ? await browser.createBrowserContext() : null;
      const page = await (context || browser).newPage();
      const setViewport = (v) => page.setViewport({ width: v.width, height: v.height, deviceScaleFactor: v.scale, isMobile: v.mobile, hasTouch: v.mobile });
      const features = (forced) => [
        { name: "prefers-color-scheme", value: theme },
        ...(reducedMotion ? [{ name: "prefers-reduced-motion", value: "reduce" }] : []),
        ...(forced ? [{ name: "forced-colors", value: "active" }] : []),
      ];
      await setViewport(viewport);
      await page.emulateMediaFeatures(features(false));
      const events = createEvents(block);
      const cdp = auth ? await page.createCDPSession() : null;
      if (auth) {
        await cdp.send("Network.setBypassServiceWorker", { bypass: true });
        await guardRequests(cdp, auth, events);
      } else listenCommon(page, events);
      if (!auth && block) {
        await page.setRequestInterception(true);
        page.on("request", (req) => {
          if (!block(req.url())) return req.continue();
          events.countBlocked();
          return req.abort("blockedbyclient");
        });
      }
      // Puppeteer's emulateMediaFeatures refuses forced-colors, so the protocol call carries the whole list.
      let session = cdp;
      const forceColors = async (on) => {
        session ||= await page.createCDPSession();
        await session.send("Emulation.setEmulatedMedia", { features: features(on) });
      };
      return wrapPage(page, events, {
        ...hooks, setViewport, forceColors, auth, cdp, close: context ? () => context.close() : null,
        preparePopup: async (popup) => {
          const session = await popup.createCDPSession();
          await session.send("Emulation.setDeviceMetricsOverride", {
            width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.scale, mobile: viewport.mobile,
          });
          await session.send("Emulation.setTouchEmulationEnabled", { enabled: viewport.mobile });
          await popup.emulateMediaFeatures(features(false));
        },
      });
    },
    async clean(origin) {
      if (home) await cleanData(await home.createCDPSession(), origin);
    },
    close: () => browser.close(),
  };
}

module.exports = (puppeteer) => {
  const adapter = { tool: "puppeteer", launches: 0, launch: (opts) => {
    adapter.launches += 1;
    return launch(puppeteer, opts);
  } };
  return adapter;
};
