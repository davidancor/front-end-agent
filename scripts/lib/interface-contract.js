// Read-only intake and trace validation for prd interface-contract.json (v1 and v2) and verification-pack JSON files.
// Never modifies contract files and never requires behavioral assertions inside a wire contract.
const fs = require("fs");
const { readJson } = require("./load");

const TEST_ID_RE = /^[a-z][a-z0-9-]*$/;
const TR_ID_RE = /^TR-[1-9][0-9]*$/;
const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const nonEmptyStrings = (arr) => (Array.isArray(arr) ? arr.filter((v) => typeof v === "string" && v.trim()) : []);

function collectUiHooks(raw, file, problems) {
  const pages = [];
  const testIds = new Set();
  const labels = new Set();
  if (raw === null || raw === undefined) return { pages, testIds, labels };
  const list = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : null;
  if (!list) {
    problems.push(`${file}: ui_hooks must be null, an object, or an array of page hook objects`);
    return { pages, testIds, labels };
  }
  list.forEach((entry, idx) => {
    if (!isObject(entry) || typeof entry.page !== "string" || !entry.page.startsWith("/")) {
      problems.push(`${file}: ui_hooks[${idx}].page must be a pathname starting with "/"`);
      return;
    }
    pages.push(entry.page);
    if (isObject(entry.test_ids)) {
      for (const [k, token] of Object.entries(entry.test_ids)) {
        if (typeof token !== "string" || !TEST_ID_RE.test(token)) {
          problems.push(`${file}: ui_hooks[${idx}].test_ids.${k} "${token}" must match ${TEST_ID_RE}`);
        } else {
          testIds.add(token);
        }
      }
    }
    if (isObject(entry.required_labels)) {
      for (const value of Object.values(entry.required_labels)) {
        if (typeof value === "string" && value.trim()) labels.add(value.trim());
      }
    }
  });
  return { pages, testIds, labels };
}

function readInterfaceContract(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return { contract: null, problems: [`interface_contract names ${file}, which does not exist`] };
  }
  const { data, problems: readErr } = readJson(file);
  if (readErr) return { contract: null, problems: readErr };
  if (!isObject(data)) return { contract: null, problems: [`${file}: expected a JSON object`] };

  const problems = [];
  const version = String(data.contract_version ?? "");
  const isV2 = data._schema === "module-7c.interface-contract.v1" || version === "2";
  if (version !== "1" && !isV2) {
    problems.push(`${file}: unsupported contract_version "${version}" (expected "1" or "2")`);
  }

  const storyIds = new Set(nonEmptyStrings(data.story_ids));
  if (!isV2 && storyIds.size === 0) {
    problems.push(`${file}: story_ids must be a non-empty array of strings`);
  }

  const operationIds = new Set();
  if (Array.isArray(data.routes)) {
    data.routes.forEach((route, i) => {
      if (!isObject(route) || typeof route.operation_id !== "string" || !route.operation_id.trim()) {
        problems.push(`${file}: routes[${i}].operation_id is required`);
      } else {
        operationIds.add(route.operation_id.trim());
      }
    });
  }
  if (isObject(data.grants_and_standins)) {
    for (const op of nonEmptyStrings(data.grants_and_standins.consumed_operations)) {
      operationIds.add(op.trim());
    }
  }

  const hooks = collectUiHooks(data.ui_hooks, file, problems);
  return {
    contract: problems.length
      ? null
      : {
          file,
          version: isV2 ? "2" : "1",
          story_ids: storyIds,
          operation_ids: operationIds,
          ui_test_ids: hooks.testIds,
          required_labels: hooks.labels,
          pages: hooks.pages,
        },
    problems,
  };
}

function readVerificationPack(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return { pack: null, problems: [`verification_pack names ${file}, which does not exist`] };
  }
  const { data, problems: readErr } = readJson(file);
  if (readErr) return { pack: null, problems: readErr };
  if (!isObject(data)) return { pack: null, problems: [`${file}: expected a JSON object`] };

  const problems = [];
  const trIds = new Set();
  const useCaseIds = new Set();
  const storyIds = new Set(nonEmptyStrings(data.story_ids));

  for (const row of Array.isArray(data.test_bindings) ? data.test_bindings : []) {
    if (!isObject(row)) continue;
    const tr = row.test_row_id || row.tr_id;
    if (typeof tr === "string" && TR_ID_RE.test(tr)) trIds.add(tr);
  }
  for (const feat of Array.isArray(data.features) ? data.features : []) {
    if (!isObject(feat)) continue;
    for (const uc of nonEmptyStrings(feat.use_case_ids || feat.use_cases)) useCaseIds.add(uc.trim());
    for (const st of nonEmptyStrings(feat.story_ids)) storyIds.add(st.trim());
    for (const sf of Array.isArray(feat.sub_features) ? feat.sub_features : []) {
      if (!isObject(sf)) continue;
      for (const tr of nonEmptyStrings(sf.test_row_ids || sf.tr_ids)) {
        if (TR_ID_RE.test(tr)) trIds.add(tr);
      }
    }
  }
  if (trIds.size === 0 && useCaseIds.size === 0 && !Array.isArray(data.features)) {
    problems.push(`${file}: expected verification-pack features or test_bindings`);
  }
  return {
    pack: problems.length ? null : { file, tr_ids: trIds, use_case_ids: useCaseIds, story_ids: storyIds },
    problems,
  };
}

function traceProblems({ findings = [], contractFiles = [], packFile = null }) {
  const problems = [];
  const allStories = new Set();
  const allOps = new Set();
  const allHooks = new Set();
  const allTrs = new Set();
  const allUcs = new Set();

  let loadedContracts = 0;
  for (const file of contractFiles) {
    const { contract, problems: p } = readInterfaceContract(file);
    problems.push(...p);
    if (!contract) continue;
    loadedContracts += 1;
    contract.story_ids.forEach((s) => allStories.add(s));
    contract.operation_ids.forEach((o) => allOps.add(o));
    contract.ui_test_ids.forEach((t) => allHooks.add(t));
  }

  let loadedPack = false;
  if (packFile) {
    const { pack, problems: p } = readVerificationPack(packFile);
    problems.push(...p);
    if (pack) {
      loadedPack = true;
      pack.tr_ids.forEach((t) => allTrs.add(t));
      pack.use_case_ids.forEach((u) => allUcs.add(u));
      pack.story_ids.forEach((s) => allStories.add(s));
    }
  }

  for (const f of findings) {
    if (!isObject(f)) continue;
    const label = f.code || "finding";
    if (loadedContracts && allStories.size > 0 && Array.isArray(f.story_ids)) {
      for (const s of f.story_ids) {
        if (!allStories.has(s)) problems.push(`${label}: story_id "${s}" is not declared in linked interface_contracts`);
      }
    }
    if (loadedContracts && typeof f.operation_id === "string" && !allOps.has(f.operation_id)) {
      problems.push(`${label}: operation_id "${f.operation_id}" is not declared in linked interface_contracts`);
    }
    if (loadedContracts && typeof f.ui_hook === "string" && !allHooks.has(f.ui_hook)) {
      problems.push(`${label}: ui_hook "${f.ui_hook}" is not declared in linked interface_contracts`);
    }
    if (loadedPack && Array.isArray(f.tr_ids)) {
      for (const tr of f.tr_ids) {
        if (!allTrs.has(tr)) problems.push(`${label}: tr_id "${tr}" is not declared in linked verification_pack`);
      }
    }
    if (loadedPack && allUcs.size > 0 && Array.isArray(f.use_case_ids)) {
      for (const uc of f.use_case_ids) {
        if (!allUcs.has(uc)) problems.push(`${label}: use_case_id "${uc}" is not declared in linked verification_pack`);
      }
    }
  }
  return problems;
}

module.exports = { readInterfaceContract, readVerificationPack, traceProblems };
