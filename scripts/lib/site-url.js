// URL rules for site-map.js. Pure functions, so a test can call them without a browser.
const TRACKING = /^(utm_.+|gclid|gbraid|wbraid|dclid|fbclid|msclkid|twclid|ttclid|yclid|li_fat_id|mc_eid|igshid)$/i;
const FILE = /\.(pdf|zip|gz|dmg|exe|csv|xlsx?|docx?|pptx?|png|jpe?g|gif|webp|svg|ico|mp3|mp4|mov|webm)$/i;

// One page, one string. Drops the hash and the tracking parameters, sorts what is left of the query,
// and strips trailing slashes, so /a and /a/ are the same page. Returns null for anything that is not http or https.
function normalise(href, base) {
  let url;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.href;
}

// Compares parsed origins (scheme, host, port), never the start of the string.
function sameOrigin(url, origin) {
  try {
    return new URL(url).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

const isPage = (url) => !FILE.test(new URL(url).pathname);

const pathOf = (url) => {
  const { pathname, search } = new URL(url);
  return pathname + search;
};

module.exports = { normalise, sameOrigin, isPage, pathOf };
