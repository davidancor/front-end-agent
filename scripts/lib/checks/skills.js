// Checks on the skill files and the agent file. Each check throws an Error that says why it failed.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const YAML = require("yaml");
const { walk, read, skillNames, rel, mustContain } = require("./files");

const BRAND_FIRST = ["improve-ui", "better-ui", "design", "funnels", "verify-ui"];
const NO_REGISTRY = ["improve-ui", "funnels", "verify-ui", "better-ui", "design", "references"];
const LINK = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const SCHEME = /^([a-z][a-z0-9+.-]*:|#|\/|\$\{|<)/i;
// Spelled in two parts so this file does not trip the check it implements.
const RESTRICTED_WORD = ["Green", "Sock"].join("");
const MAY_NAME_IT = new Set(["README.md", "ATTRIBUTION.md"]);

const skillFile = (P, name) => path.join(P, "skills", name, "SKILL.md");
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function frontmatter(P) {
  const bad = [];
  for (const name of skillNames(P)) {
    const file = skillFile(P, name);
    if (!fs.existsSync(file)) {
      bad.push(`${rel(P, path.dirname(file))} has no SKILL.md`);
      continue;
    }
    const match = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) {
      bad.push(`${rel(P, file)} does not start with frontmatter`);
      continue;
    }
    try {
      const fields = YAML.parse(match[1], { strict: true });
      if (fields?.name !== name || typeof fields.description !== "string" || !fields.description.trim()) {
        throw new Error("frontmatter requires the skill directory name and a description");
      }
    } catch (error) {
      bad.push(`${rel(P, file)}: ${error.message.split("\n")[0]}`);
    }
  }
  if (bad.length) throw new Error(bad.slice(0, 5).join("; "));
}

function brokenLinks(P, file) {
  const broken = [];
  let fenced = false;
  read(file).split("\n").forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return;
    for (const m of line.replace(/`[^`]*`/g, "").matchAll(LINK)) {
      if (SCHEME.test(m[1])) continue;
      const target = path.resolve(path.dirname(file), decodeURIComponent(m[1].split(/[#?]/)[0]));
      if (!fs.existsSync(target)) broken.push(`${rel(P, file)}:${i + 1} ${m[1]}`);
    }
  });
  return broken;
}

function links(P) {
  const files = [...walk(path.join(P, "skills"), (f) => f.endsWith(".md")), ...walk(path.join(P, "agents"), (f) => f.endsWith(".md"))];
  const broken = files.flatMap((f) => brokenLinks(P, f));
  if (broken.length) throw new Error(`${broken.length} broken: ${broken.slice(0, 5).join("; ")}`);
}

function registryReadOnly(P) {
  const hits = NO_REGISTRY.flatMap((name) => walk(path.join(P, "skills", name)).filter((f) => read(f).includes("brands.json")).map((f) => rel(P, f)));
  if (hits.length) throw new Error(`mentions brands.json: ${hits.join(", ")}`);
}

// skills/vendored.json pins the upstream SKILL.md hash of each vendored skill. `ours` marks one edited here.
function vendored(P) {
  return Object.entries(JSON.parse(read(path.join(P, "skills", "vendored.json"))));
}

function adapted(P) {
  const back = vendored(P).filter(([name, v]) => v.ours && sha(skillFile(P, name)) === v.upstream).map(([name]) => name);
  if (back.length) throw new Error(`matches its upstream copy again: ${back.join(", ")}`);
}

function byteForByte(P) {
  const bad = vendored(P).filter(([name, v]) => !v.ours && fs.existsSync(path.dirname(skillFile(P, name)))
    && (!fs.existsSync(skillFile(P, name)) || sha(skillFile(P, name)) !== v.upstream)).map(([name]) => name);
  if (bad.length) throw new Error(`differs from its upstream hash: ${bad.join(", ")}`);
}

function provenance(P) {
  if (fs.existsSync(path.join(P, "skills", "12-principles-of-animation"))) throw new Error("skills/12-principles-of-animation exists");
  const named = walk(P).filter((f) => !MAY_NAME_IT.has(path.basename(f)) && fs.readFileSync(f).includes(RESTRICTED_WORD));
  if (named.length) throw new Error(`names the restricted library: ${named.map((f) => rel(P, f)).join(", ")}`);
  const upstream = "designer-skills";
  const planning = ["front-end", "skill", "planning"].join("-");
  const places = [path.join(P, "..", upstream), path.join(P, "..", planning, "sources", upstream),
    path.join(P, "..", "..", planning, "sources", upstream)];
  const designer = places.find((d) => fs.existsSync(d));
  if (!designer) {
    if (process.env.FE_CHECK_UPSTREAM_SOURCES === "1") {
      throw new Error(`designer-skills clone not found. Looked in: ${places.join(", ")}`);
    }
    return;
  }
  const theirs = new Set(walk(designer, (f) => path.basename(f) === "SKILL.md").map(sha));
  const copied = walk(path.join(P, "skills")).filter((f) => theirs.has(sha(f)));
  if (copied.length) throw new Error(`identical to a designer-skills SKILL.md: ${copied.map((f) => rel(P, f)).join(", ")}`);
}

const phrase = (file, text) => (P) => mustContain(P, path.join(P, ...file), text);

const brandFirst = (P) => BRAND_FIRST.forEach((name) => mustContain(P, skillFile(P, name), "Resolve the brand with the `brand` skill"));

function routing(P, _ctx, text = read(path.join(P, "agents/front-end.md"))) {
  const signed = [...text.matchAll(/Signed-in reviews follow \`([^\`]+)\`/gi)];
  const direct = [...text.matchAll(/Public reviews follow \`([^\`]+)\` directly/gi)];
  if (signed.length !== 1 || signed[0][1] !== "product-ux → improve-ui" ||
      direct.length !== 1 || direct[0][1] !== "improve-ui" ||
      /(?:a review ask|(?:all|any|every) reviews?|whichever skill)[^.\n]*(?:improve-ui|product-ux)/i.test(text))
    throw new Error("Ambiguous public or signed-in review routing");
}

module.exports = [
  ["frontmatter", frontmatter],
  ["links", links],
  ["brand-first", brandFirst],
  ["routing", routing],
  ["existing-page", phrase(["skills", "design", "SKILL.md"], "## An existing page")],
  ["report-line", phrase(["skills", "improve-ui", "SKILL.md"], "`ran: steps` or `loaded, not run: reason`")],
  ["rerun", phrase(["skills", "verify-ui", "SKILL.md"], "experience.js")],
  ["registry-read-only", registryReadOnly],
  ["adapted", adapted],
  ["byte-for-byte", byteForByte],
  ["provenance", provenance],
  ["unit-rule", phrase(["skills", "funnels", "sources", "README.md"], "the same unit")],
];
