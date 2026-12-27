// File helpers the checks share. Nothing here writes.
const fs = require("fs");
const path = require("path");

const SKIPPED_DIRS = new Set(["node_modules", ".git"]);

function walk(dir, keep = () => true) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED_DIRS.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full, keep);
    return keep(full) ? [full] : [];
  });
}

const read = (file) => fs.readFileSync(file, "utf8");

const skillNames = (P) => fs.readdirSync(path.join(P, "skills"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

const rel = (P, file) => path.relative(P, file);

function mustContain(P, file, phrase) {
  if (!fs.existsSync(file)) throw new Error(`${rel(P, file)} does not exist`);
  if (!read(file).includes(phrase)) throw new Error(`${rel(P, file)} does not contain: ${phrase}`);
}

module.exports = { walk, read, skillNames, rel, mustContain };
