// One launcher for every script. It owns the temp profile and deletes it in finally.
// Callers set process.exitCode. None may call process.exit while a browser is open.
const fs = require("fs");
const os = require("os");
const path = require("path");

const PROFILE_PREFIX = "front-end-";
const BLOCKED_SUFFIXES = [
  "googletagmanager.com",
  "google-analytics.com",
  "analytics.google.com",
  "clarity.ms",
  "connect.facebook.net",
  "facebook.com",
  "facebook.net",
  "doubleclick.net",
  "googleadservices.com",
];
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

function platformBrowsers() {
  switch (process.platform) {
    case "darwin":
      return ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"];
    case "linux":
      return ["/snap/bin/chromium", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"];
    case "win32":
      return [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
        .filter(Boolean)
        .flatMap((dir) => [
          path.join(dir, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(dir, "Chromium", "Application", "chrome.exe"),
        ]);
    default:
      return [];
  }
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function chromePath() {
  if (process.env.CHROME_PATH) {
    const specified = path.resolve(process.env.CHROME_PATH);
    if (!isExecutable(specified)) throw new Error(`CHROME_PATH is not an executable file: ${specified}`);
    return specified;
  }
  const installed = platformBrowsers().find(isExecutable);
  if (installed) return installed;
  const bundled = require("playwright-core").chromium.executablePath();
  if (isExecutable(bundled)) return bundled;
  throw new Error("Chromium not found. Set CHROME_PATH or run npx playwright-core install chromium in scripts/.");
}

function isBlockedHost(host) {
  return BLOCKED_SUFFIXES.some((s) => host === s || host.endsWith("." + s));
}

function isBlockedUrl(url) {
  try {
    return isBlockedHost(new URL(url).hostname);
  } catch {
    return false;
  }
}

function shouldBlock(base, mode) {
  if (mode === "on") return true;
  if (mode === "off") return false;
  return !LOCAL_HOSTS.includes(new URL(base).hostname);
}

// A blocker is the predicate the adapters call for every request. Null means no interception.
function makeBlocker(enabled) {
  return enabled ? isBlockedUrl : null;
}

function removeProfile(dir) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

async function withProfile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
  try {
    return await fn(dir);
  } finally {
    removeProfile(dir);
  }
}

async function withBrowser(adapter, fn) {
  const executablePath = chromePath();
  const args = ["--no-first-run", "--no-default-browser-check", "--disable-gpu"];
  if (process.platform === "linux" && (process.getuid() === 0 || process.env.CI || executablePath.startsWith("/snap/bin/"))) {
    args.push("--no-sandbox");
  }
  return withProfile(async (userDataDir) => {
    const browser = await adapter.launch({ executablePath, userDataDir, args });
    try {
      return await fn(browser);
    } finally {
      await browser.close().catch(() => {});
    }
  });
}

module.exports = { shouldBlock, makeBlocker, withBrowser };
