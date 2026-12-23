// Authenticated captures accept only disposable loopback fixtures.
const fs = require("fs");

const AUTH_FLAGS = ["storage-state", "expect-selector", "expect-path"];
const AUTH_ARGS = "[--storage-state <file> --expect-selector <css> --expect-path <pathname[,pathname]>]";
const AUTH_FAILURE = "Signed-in evidence unavailable for the expected fixture workspace.";

function urlOf(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function hasOnly(record, keys) {
  return record && typeof record === "object" && !Array.isArray(record)
    && Object.keys(record).every((key) => keys.includes(key));
}

function loadAuth(flags, target) {
  if (!AUTH_FLAGS.some((flag) => Object.hasOwn(flags, flag))) return null;
  if (!AUTH_FLAGS.every((flag) => flags[flag]?.trim())) {
    throw new Error("Signed-in capture requires --storage-state, --expect-selector and --expect-path.");
  }
  const url = urlOf(target);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Signed-in capture requires a loopback fixture origin.");
  }
  // The page the walk starts on, then each page it may move to.
  const pathnames = flags["expect-path"].split(",");
  if (pathnames.some((p) => !p.startsWith("/") || urlOf(url.origin + p)?.pathname !== p || loginPath(p))) {
    throw new Error("Signed-in capture requires a protected --expect-path pathname.");
  }

  let state;
  try {
    state = JSON.parse(fs.readFileSync(flags["storage-state"], "utf8"));
  } catch {
    throw new Error("Could not read --storage-state as JSON.");
  }
  if (state?.origin !== url.origin) throw new Error("Storage state origin must match the loopback fixture origin.");
  const sameSite = ["Strict", "Lax", "None"];
  const cookieKeys = ["name", "value", "domain", "path", "expires", "httpOnly", "secure", "sameSite"];
  const validCookie = (c) => hasOnly(c, cookieKeys)
    && typeof c.name === "string" && c.name.length > 0 && typeof c.value === "string"
    && [url.hostname, "." + url.hostname].includes(c.domain)
    && typeof c.path === "string" && c.path.startsWith("/")
    && Number.isFinite(c.expires) && (c.expires === -1 || c.expires > Date.now() / 1000)
    && typeof c.httpOnly === "boolean" && typeof c.secure === "boolean" && sameSite.includes(c.sameSite);
  const validOrigin = (o) => hasOnly(o, ["origin", "localStorage"]) && o.origin === url.origin
    && Array.isArray(o.localStorage) && o.localStorage.every((i) => hasOnly(i, ["name", "value"])
      && typeof i.name === "string" && typeof i.value === "string");

  if (!hasOnly(state, ["origin", "cookies", "origins"]) || !Array.isArray(state.cookies)
    || !state.cookies.every(validCookie) || !Array.isArray(state.origins)
    || state.origins.length > 1 || !state.origins.every(validOrigin)) {
    throw new Error("Storage state contains unsupported, foreign, or expired fixture data.");
  }
  const storage = state.origins[0]?.localStorage || [];
  if (!state.cookies.length && !storage.length) throw new Error("Storage state has no fixture session data.");
  return { origin: url.origin, pathnames, selector: flags["expect-selector"], cookies: state.cookies, storage };
}

function loginPath(pathname) {
  return /(?:^|\/)(?:login|log-in|signin|sign-in)(?:\/|$)/i.test(pathname);
}

function assertTarget(auth, target) {
  if (!auth) return;
  const url = urlOf(target);
  if (url?.origin !== auth.origin || url.username || url.password || !auth.pathnames.includes(url.pathname)) {
    throw new Error(AUTH_FAILURE);
  }
}

function restoreLocalStorage({ origin, storage }) {
  if (window.top !== window || location.origin !== origin) return;
  localStorage.clear();
  for (const { name, value } of storage) localStorage.setItem(name, value);
}

async function guardRequests(cdp, auth, events) {
  cdp.on("Fetch.requestPaused", ({ requestId, request }) => {
    const url = urlOf(request.url);
    const allowed = url?.origin === auth.origin && !url.username && !url.password;
    if (!allowed) events.countBlocked();
    const command = allowed ? "Fetch.continueRequest" : "Fetch.failRequest";
    // Closing a tab can cancel a request before the interception reply arrives.
    void cdp.send(command, { requestId, ...(!allowed && { errorReason: "BlockedByClient" }) }).catch(() => {});
  });
  await cdp.send("Fetch.enable");
}

async function restoreForNavigation(cdp, { origin, cookies, storage }, navigate) {
  await cdp.send("Network.setCookies", {
    cookies: cookies.map(({ domain, expires, ...cookie }) => ({
      ...cookie, url: origin, ...(domain.startsWith(".") && { domain }), ...(expires !== -1 && { expires }),
    })),
  });
  await cdp.send("Page.enable");
  const payload = JSON.stringify({ origin, storage });
  const { identifier } = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(${restoreLocalStorage})(${payload})`,
  });
  try {
    return await navigate();
  } finally {
    await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  }
}

module.exports = { AUTH_FLAGS, AUTH_ARGS, AUTH_FAILURE, loadAuth, assertTarget, guardRequests, restoreForNavigation };
