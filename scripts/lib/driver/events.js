// Console and network events for one page, shared by both adapters.
// Requests the blocker aborts are counted once and never reported as failures.
const MAX_TEXT = 300;
// Puppeteer's Chrome asks for the tab icon and Playwright's does not. Neither driver reports it.
const TAB_ICON = /\/favicon\.ico(\?|$)/;

function createEvents(block) {
  let buffer = { console_errors: [], failed_requests: [] };
  let blocked = 0;
  const documents = new Map();
  const own = (url) => !(url && (TAB_ICON.test(url) || (block && block(url))));
  const clip = (text) => String(text).slice(0, MAX_TEXT);
  return {
    consoleError(text, url) {
      if (own(url)) buffer.console_errors.push(clip(text));
    },
    requestFailed(text, url) {
      if (own(url)) buffer.failed_requests.push(clip(text));
    },
    documentResponse(tab, status, url) {
      documents.set(tab, { status, url });
    },
    lastDocument: (tab) => documents.get(tab),
    badResponse(status, url) {
      if (status >= 400 && own(url)) buffer.failed_requests.push(clip(`${status} ${url}`));
    },
    countBlocked() {
      blocked += 1;
    },
    blockedCount: () => blocked,
    drain() {
      const out = buffer;
      buffer = { console_errors: [], failed_requests: [] };
      return out;
    },
  };
}

module.exports = { createEvents };
