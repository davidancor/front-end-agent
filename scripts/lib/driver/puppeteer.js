// Puppeteer adapter. Takes the puppeteer or puppeteer-core module.
const { createEvents } = require("./events");
const { wrapPage, listenCommon, cleanData } = require("./page");

const hooks = {
  waitIdle: (page, ms) => page.waitForNetworkIdle({ idleTime: 500, timeout: ms }),
  select: (handle, value) => handle.select(value),
};

async function launch(puppeteer, { executablePath, userDataDir, args }) {
  const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir, args });
  const home = (await browser.pages())[0] || (await browser.newPage());
  return {
    // reducedMotion opens the page as a visitor who set that preference, so it holds from the first request.
    async newPage({ viewport, theme, block, reducedMotion = false }) {
      const page = await browser.newPage();
      const setViewport = (v) => page.setViewport({ width: v.width, height: v.height, deviceScaleFactor: v.scale, isMobile: v.mobile, hasTouch: v.mobile });
      const features = (forced) => [
        { name: "prefers-color-scheme", value: theme },
        ...(reducedMotion ? [{ name: "prefers-reduced-motion", value: "reduce" }] : []),
        ...(forced ? [{ name: "forced-colors", value: "active" }] : []),
      ];
      await setViewport(viewport);
      await page.emulateMediaFeatures(features(false));
      const events = createEvents(block);
      listenCommon(page, events);
      if (block) {
        await page.setRequestInterception(true);
        page.on("request", (req) => {
          if (!block(req.url())) return req.continue();
          events.countBlocked();
          return req.abort("blockedbyclient");
        });
      }
      // Puppeteer's emulateMediaFeatures refuses forced-colors, so the protocol call carries the whole list.
      let session = null;
      const forceColors = async (on) => {
        session ||= await page.createCDPSession();
        await session.send("Emulation.setEmulatedMedia", { features: features(on) });
      };
      return wrapPage(page, events, { ...hooks, setViewport, forceColors });
    },
    async clean(origin) {
      await cleanData(await home.createCDPSession(), origin);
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
