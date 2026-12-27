// Reads a funnel, an experience, or a folder of experiences and validates every file.
// Nothing here opens a browser. Problems come back as strings that name the file and the field.
const fs = require("fs");
const path = require("path");
const Ajv = require("ajv");

const SCHEMA_DIR = path.join(__dirname, "..", "schemas");
const { WALK_FLAGS } = require("./ledger");
const ajv = new Ajv({ allErrors: true, strictTypes: false });
const validators = {};

function validatorFor(kind) {
  if (!validators[kind]) {
    const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, `${kind}.schema.json`), "utf8"));
    validators[kind] = ajv.compile(schema);
  }
  return validators[kind];
}

function describe(err) {
  const where = err.instancePath || "(top level)";
  if (err.keyword === "required") return `${where}/${err.params.missingProperty} is required`;
  if (err.keyword === "additionalProperties") return `${where}/${err.params.additionalProperty} is not allowed`;
  return `${where} ${err.message}`;
}

function schemaProblems(kind, data) {
  const validate = validatorFor(kind);
  if (validate(data)) return [];
  return validate.errors.filter((e) => e.keyword !== "if").map(describe);
}

function badRegex(value) {
  try {
    new RegExp(value, "i");
    return null;
  } catch (e) {
    return e.message;
  }
}

function expectProblems(exp) {
  const problems = [];
  exp.steps.forEach((step, i) => {
    if (step.do !== "expect") return;
    if (!(step.read in (exp.read || {}))) problems.push(`/steps/${i}/read "${step.read}" is not a key of read`);
    for (const field of ["matches", "today"]) {
      const bad = step[field] !== undefined && badRegex(step[field]);
      if (bad) problems.push(`/steps/${i}/${field} is not a regular expression: ${bad}`);
    }
  });
  const ids = exp.steps.map((s) => s.id);
  ids.forEach((id, i) => ids.indexOf(id) !== i && problems.push(`/steps/${i}/id "${id}" is used twice`));
  return problems;
}

function readJson(file) {
  try {
    return { data: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    return { problems: [`${file}: cannot read as JSON: ${e.message}`] };
  }
}

function loadExperience(file) {
  const { data, problems } = readJson(file);
  if (problems) return { problems };
  const found = schemaProblems("experience", data);
  const all = found.length ? found : expectProblems(data);
  return all.length ? { problems: all.map((p) => `${file}: ${p}`) } : { experience: data, file };
}

function experiencesDirOf(funnelFileOrDir) {
  const target = path.resolve(funnelFileOrDir);
  if (fs.existsSync(target) && fs.lstatSync(target, { throwIfNoEntry: false })?.isDirectory()) {
    return path.resolve(target, "..", "experiences");
  }
  return path.resolve(path.dirname(target), "..", "experiences");
}

function isRegularFileInside(dir, filePath) {
  const dirStat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
  const st = fs.lstatSync(filePath, { throwIfNoEntry: false });
  if (!st || st.isSymbolicLink() || !st.isFile()) return false;
  try {
    const realDir = fs.realpathSync(dir);
    const realFile = fs.realpathSync(filePath);
    const rel = path.relative(realDir, realFile);
    return Boolean(rel) && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

function loadExperiencesCatalog(funnelFileOrDir) {
  const dir = experiencesDirOf(funnelFileOrDir);
  const byStem = new Map();
  const byName = new Map();
  const invalidStems = new Map();
  const dirStat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    return { dir, byStem, byName, invalidStems };
  }
  for (const entry of fs.readdirSync(dir).sort()) {
    if (!entry.endsWith(".json")) continue;
    const stem = entry.slice(0, -5);
    const full = path.join(dir, entry);
    if (!isRegularFileInside(dir, full)) {
      invalidStems.set(stem, [`${full}: must be a regular non-symlink file inside ${dir}`]);
      continue;
    }
    const loaded = loadExperience(full);
    if (loaded.experience) {
      const rec = { stem, file: full, experience: loaded.experience };
      byStem.set(stem, rec);
      byName.set(loaded.experience.name, rec);
    } else {
      invalidStems.set(stem, loaded.problems || [`${full}: invalid experience`]);
    }
  }
  return { dir, byStem, byName, invalidStems };
}

function validExperienceStems(funnelFileOrDir) {
  return new Set(loadExperiencesCatalog(funnelFileOrDir).byStem.keys());
}

function experienceFiles(funnelFile, funnel, stage) {
  const dir = experiencesDirOf(funnelFile);
  const files = [];
  funnel.stages.forEach((s, i) => {
    if (stage && s.id !== stage) return;
    s.experiences.forEach((name, e) => {
      const file = path.resolve(dir, `${name}.json`);
      files.push({ file, where: `${funnelFile}: /stages/${i}/experiences/${e}`, stage: s.id });
    });
  });
  return files;
}

function loadFunnel(file, funnel, stage) {
  const found = schemaProblems("funnel", funnel);
  if (found.length) return { problems: found.map((p) => `${file}: ${p}`) };
  const ids = funnel.stages.map((s) => s.id);
  if (stage && !ids.includes(stage)) return { problems: [`${file}: --stage "${stage}" is not a stage of this funnel. Valid ids: ${ids.join(", ")}`] };
  const wanted = experienceFiles(file, funnel, stage);
  if (!wanted.length) return { problems: [`${file}: ${stage ? `stage "${stage}"` : "no stage of this funnel"} lists no experiences, so there is nothing to walk`] };
  const expDir = experiencesDirOf(file);
  const missing = wanted.filter((f) => !isRegularFileInside(expDir, f.file));
  if (missing.length) return { problems: missing.map((f) => `${f.where} names ${f.file}, which does not exist`) };
  return { files: [...new Set(wanted.map((f) => f.file))], stages: stagesOf(wanted), surface: funnel.surface || null };
}

function stagesOf(wanted) {
  const ids = [...new Set(wanted.map((f) => f.stage))];
  return ids.map((id) => ({ id, files: wanted.filter((f) => f.stage === id).map((f) => f.file) }));
}

const fieldName = (on) => (on.css !== undefined ? `css ${on.css}` : `${on.role}${on.name ? ` "${on.name}"` : ""}`);
const casedFields = (exp) => exp.steps.filter((s) => s.do === "cases").map((s) => fieldName(s.on));
const isNumber = (text) => text.trim() !== "" && Number.isFinite(Number(text));

// Maps each typed field to whether a number was typed into it. Cases probe numbers, so only those fields can be refused.
function typedFields(exp) {
  const fields = new Map();
  for (const step of exp.steps.filter((s) => s.do === "type")) {
    const name = fieldName(step.on);
    fields.set(name, fields.get(name) || isNumber(step.text));
  }
  return fields;
}

function uncoveredIn(items) {
  const covered = new Set(items.flatMap((item) => casedFields(item.experience)));
  return items
    .map((item) => ({ item, fields: [...typedFields(item.experience)].filter(([name]) => !covered.has(name)) }))
    .filter(({ fields }) => fields.length);
}

function stageGaps(stages, loaded) {
  const byFile = new Map(loaded.filter((l) => l.experience).map((l) => [l.file, l]));
  return stages.flatMap((stage) => {
    const items = stage.files.map((file) => byFile.get(file)).filter(Boolean);
    return uncoveredIn(items).map((gap) => ({ ...gap, stage: stage.id }));
  });
}

const gapProblems = ({ item, fields, stage }) =>
  fields.filter(([, numeric]) => numeric).map(([field]) => `${item.file}: it types a number into the ${field} and no experience of stage "${stage}" has a cases step for it. Add one.`);

// An approved file with a bare numeric field does not load. Any other bare field only carries the flag.
function applyGaps(loaded, gaps) {
  return loaded.map((entry) => {
    const own = gaps.filter((gap) => gap.item.file === entry.file);
    if (!own.length) return entry;
    const problems = entry.experience.status === "approved" ? own.flatMap(gapProblems) : [];
    if (problems.length) return { file: entry.file, problems };
    return { ...entry, experience: { ...entry.experience, flags: [WALK_FLAGS.noCases] } };
  });
}

function loadFiles(files, stages) {
  const loaded = files.map((file) => ({ file, ...loadExperience(file) }));
  const guarded = stages ? applyGaps(loaded, stageGaps(stages, loaded)) : loaded;
  return { experiences: guarded.filter((l) => l.experience), problems: guarded.flatMap((l) => l.problems || []) };
}

// Returns { experiences: [{ experience, file }], problems: [string], surface: string | null }.
function loadInput(input, { stage = null } = {}) {
  const target = path.resolve(input);
  if (!fs.existsSync(target)) return { experiences: [], problems: [`${input} does not exist`], surface: null };
  const notFunnel = { experiences: [], problems: [`--stage needs a funnel file, and ${input} is not one`], surface: null };
  let files = [target];
  let stages = null;
  let surface = null;
  if (fs.statSync(target).isDirectory()) {
    if (stage) return notFunnel;
    files = fs.readdirSync(target).filter((f) => f.endsWith(".json")).sort().map((f) => path.join(target, f));
    if (!files.length) return { experiences: [], problems: [`${input} holds no .json files`], surface: null };
  } else {
    const { data, problems } = readJson(target);
    if (problems) return { experiences: [], problems, surface: null };
    if (Array.isArray(data.stages)) {
      const funnel = loadFunnel(target, data, stage);
      if (funnel.problems) return { experiences: [], problems: funnel.problems, surface: null };
      files = funnel.files;
      stages = funnel.stages;
      surface = funnel.surface || null;
    } else if (stage) {
      return notFunnel;
    }
  }
  return { ...loadFiles(files, stages), surface };
}

module.exports = { loadInput, loadExperience, schemaProblems, readJson, experiencesDirOf, isRegularFileInside, validExperienceStems, loadExperiencesCatalog };
