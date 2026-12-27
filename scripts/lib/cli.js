// Reads the experience.js command line. Throws a plain Error with the usage problem.
const { AUTH_FLAGS, AUTH_ARGS, loadAuth } = require("./driver/auth");

const USAGE = `usage: node experience.js <funnel.json | experience.json | folder> --base <url> --out <dir> [--repo <dir>] [--stage <id>] [--driver playwright|puppeteer] [--sizes phone,desktop] [--phone 375] [--desktop 1280] [--themes dark,light] [--block-analytics auto|on|off] [--sweep] ${AUTH_ARGS} [--app] [--strict]`;
const VALUE_FLAGS = ["base", "out", "repo", "stage", "driver", "sizes", "phone", "desktop", "themes", "block-analytics", ...AUTH_FLAGS];
const SWITCH_FLAGS = ["sweep", "app", "strict"];

function listOf(value, allowed, flag) {
  const items = value.split(",").map((s) => s.trim()).filter(Boolean);
  const bad = items.find((i) => !allowed.includes(i));
  if (!items.length || bad) throw new Error(`--${flag} takes ${allowed.join(" and/or ")}${bad ? `, not "${bad}"` : ""}`);
  return items;
}

function width(value, flag) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`--${flag} takes a positive whole number of pixels`);
  return n;
}

function viewportOf(name, phone, desktop) {
  return name === "phone" ? { width: phone, height: 812, scale: 2, mobile: true } : { width: desktop, height: 800, scale: 1, mobile: false };
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) {
      positional.push(argv[i]);
      continue;
    }
    const name = argv[i].slice(2);
    if (SWITCH_FLAGS.includes(name)) {
      flags[name] = true;
      continue;
    }
    if (!VALUE_FLAGS.includes(name)) throw new Error(`unknown flag ${argv[i]}\n${USAGE}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith("--")) throw new Error(`--${name} needs a value`);
    flags[name] = argv[++i];
  }
  if (positional.length !== 1) throw new Error(USAGE);
  if (!flags.base) throw new Error(`--base is required\n${USAGE}`);
  if (!flags.out) throw new Error(`--out is required\n${USAGE}`);
  try {
    new URL(flags.base);
  } catch {
    throw new Error(`--base "${flags.base}" is not a URL`);
  }
  const mode = flags["block-analytics"] || "auto";
  if (!["auto", "on", "off"].includes(mode)) throw new Error("--block-analytics takes auto, on, or off");
  if (flags.driver && !["playwright", "puppeteer"].includes(flags.driver)) throw new Error("--driver takes playwright or puppeteer");
  const phone = width(flags.phone || "375", "phone");
  const desktop = width(flags.desktop || "1280", "desktop");
  const sizeOf = (name) => ({ name, viewport: viewportOf(name, phone, desktop) });
  const themes = listOf(flags.themes || "dark,light", ["dark", "light"], "themes");
  return {
    input: positional[0],
    auth: loadAuth(flags, flags.base),
    base: flags.base,
    out: flags.out,
    repo: flags.repo || null,
    stage: flags.stage || null,
    driver: flags.driver || null,
    blockMode: mode,
    sizes: listOf(flags.sizes || "phone,desktop", ["phone", "desktop"], "sizes").map(sizeOf),
    themes,
    sweep: flags.sweep ? { size: sizeOf("phone"), theme: themes[0] } : null,
    strict: Boolean(flags.strict || flags.app),
  };
}

module.exports = { parseArgs };
