// Read-only intake and trace validation for prd interface-contract.json (v1 and v2) and verification-pack JSON files.
// Never modifies contract files and never requires behavioral assertions inside a wire contract.
const fs = require("fs");
const path = require("path");
const { readJson } = require("./load");

const TEST_ID_RE = /^[a-z][a-z0-9-]*$/;
const TR_ID_RE = /^TR-[1-9][0-9]*$/;
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const MUTATING_STEP_KINDS = new Set(["click", "type", "select"]);
const DEFECT_TAGS = new Set([
  "missing_ui_entry",
  "hidden_control",
  "misrouted_action",
  "unexplained_block",
  "cross_surface_mismatch",
  "slow_route_tti",
  "tenant_hygiene_leak",
]);
const isObject = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const nonEmptyStrings = (arr) => (Array.isArray(arr) ? arr.filter((v) => typeof v === "string" && v.trim()) : []);

function addToSetMap(map, key, value) {
  if (typeof key !== "string" || !key.trim() || typeof value !== "string" || !value.trim()) return;
  const k = key.trim();
  const v = value.trim();
  let set = map.get(k);
  if (!set) {
    set = new Set();
    map.set(k, set);
  }
  set.add(v);
}

function addLabelMapping(map, label, testId) {
  if (typeof label !== "string" || !label.trim() || typeof testId !== "string" || !TEST_ID_RE.test(testId)) return;
  const trimmed = label.trim();
  addToSetMap(map, trimmed, testId);
  const lower = trimmed.toLowerCase();
  if (lower !== trimmed) addToSetMap(map, lower, testId);
}

function mergeSetMaps(target, source) {
  if (!source) return;
  for (const [key, set] of source.entries()) {
    for (const value of set) addToSetMap(target, key, value);
  }
}

function ensureUcBinding(map, uc) {
  const id = uc.trim();
  let entry = map.get(id);
  if (!entry) {
    entry = { hooks: new Set(), ops: new Set(), trs: new Set() };
    map.set(id, entry);
  }
  return entry;
}

function recordUcBinding(map, uc, binding) {
  if (typeof uc !== "string" || !uc.trim()) return;
  if (!binding.tr_id && !binding.operation_id && !binding.ui_test_id) return;
  const entry = ensureUcBinding(map, uc);
  if (binding.tr_id) entry.trs.add(binding.tr_id);
  if (binding.operation_id) entry.ops.add(binding.operation_id);
  if (binding.ui_test_id) entry.hooks.add(binding.ui_test_id);
}

function collectUiHooks(raw, file, problems) {
  const pages = [];
  const testIds = new Set();
  const labels = new Set();
  const labelToTestIds = new Map();
  const opToTestIds = new Map();
  if (raw === null || raw === undefined) return { pages, testIds, labels, labelToTestIds, opToTestIds };
  const list = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : null;
  if (!list) {
    problems.push(`${file}: ui_hooks must be null, an object, or an array of page hook objects`);
    return { pages, testIds, labels, labelToTestIds, opToTestIds };
  }
  list.forEach((entry, idx) => {
    if (!isObject(entry)) {
      problems.push(`${file}: ui_hooks[${idx}] must be an object with page or route_path starting with "/"`);
      return;
    }
    const page = typeof entry.page === "string"
      ? entry.page
      : (typeof entry.route_path === "string" ? entry.route_path : null);
    if (!page || !page.startsWith("/")) {
      problems.push(`${file}: ui_hooks[${idx}].page must be a pathname starting with "/"`);
      return;
    }
    pages.push(page);
    const entryTestIds = new Set();
    const testIdsByKey = new Map();
    if (typeof entry.test_id === "string") {
      if (!TEST_ID_RE.test(entry.test_id)) {
        problems.push(`${file}: ui_hooks[${idx}].test_id "${entry.test_id}" must match ${TEST_ID_RE}`);
      } else {
        testIds.add(entry.test_id);
        entryTestIds.add(entry.test_id);
      }
    }
    if (isObject(entry.test_ids)) {
      for (const [k, token] of Object.entries(entry.test_ids)) {
        if (typeof token !== "string" || !TEST_ID_RE.test(token)) {
          problems.push(`${file}: ui_hooks[${idx}].test_ids.${k} "${token}" must match ${TEST_ID_RE}`);
        } else {
          testIds.add(token);
          entryTestIds.add(token);
          testIdsByKey.set(k, token);
        }
      }
    } else if (Array.isArray(entry.test_ids)) {
      entry.test_ids.forEach((token, j) => {
        if (typeof token !== "string" || !TEST_ID_RE.test(token)) {
          problems.push(`${file}: ui_hooks[${idx}].test_ids[${j}] "${token}" must match ${TEST_ID_RE}`);
        } else {
          testIds.add(token);
          entryTestIds.add(token);
        }
      });
    }
    if (isObject(entry.required_labels)) {
      for (const [k, value] of Object.entries(entry.required_labels)) {
        if (typeof value === "string" && value.trim()) {
          const trimmed = value.trim();
          labels.add(trimmed);
          if (testIdsByKey.has(k)) {
            addLabelMapping(labelToTestIds, trimmed, testIdsByKey.get(k));
          }
        }
      }
    }
    for (const rawLabel of [entry.label, entry.required_label]) {
      if (typeof rawLabel === "string" && rawLabel.trim()) {
        const trimmed = rawLabel.trim();
        labels.add(trimmed);
        for (const tid of entryTestIds) addLabelMapping(labelToTestIds, trimmed, tid);
      }
    }
    const entryOps = new Set();
    if (typeof entry.operation_id === "string" && entry.operation_id.trim()) entryOps.add(entry.operation_id.trim());
    if (typeof entry.contract_id === "string" && entry.contract_id.trim()) entryOps.add(entry.contract_id.trim());
    for (const op of nonEmptyStrings(entry.operation_ids)) entryOps.add(op.trim());
    for (const op of entryOps) {
      for (const tid of entryTestIds) addToSetMap(opToTestIds, op, tid);
    }
  });
  return { pages, testIds, labels, labelToTestIds, opToTestIds };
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
  const writeOperationIds = new Set();
  if (Array.isArray(data.routes)) {
    data.routes.forEach((route, i) => {
      if (!isObject(route)) {
        problems.push(`${file}: routes[${i}].operation_id is required`);
        return;
      }
      const opId = typeof route.operation_id === "string" && route.operation_id.trim()
        ? route.operation_id.trim()
        : (isV2 && typeof route.contract_id === "string" && route.contract_id.trim() ? route.contract_id.trim() : null);
      if (!opId) {
        problems.push(`${file}: routes[${i}].${isV2 ? "contract_id" : "operation_id"} is required`);
        return;
      }
      operationIds.add(opId);
      if (typeof route.method === "string" && WRITE_METHODS.has(route.method.trim().toUpperCase())) {
        writeOperationIds.add(opId);
      }
    });
  }
  if (isObject(data.grants_and_standins) && Array.isArray(data.grants_and_standins.consumed_operations)) {
    for (const entry of data.grants_and_standins.consumed_operations) {
      if (typeof entry === "string" && entry.trim()) {
        operationIds.add(entry.trim());
      } else if (isObject(entry)) {
        const id = typeof entry.contract_id === "string" && entry.contract_id.trim()
          ? entry.contract_id.trim()
          : (typeof entry.operation_id === "string" && entry.operation_id.trim() ? entry.operation_id.trim() : null);
        if (id) {
          operationIds.add(id);
          if (typeof entry.method === "string" && WRITE_METHODS.has(entry.method.trim().toUpperCase())) {
            writeOperationIds.add(id);
          }
        }
      }
    }
  }

  const hooks = collectUiHooks(data.ui_hooks, file, problems);
  const opToTestIds = hooks.opToTestIds;
  if (operationIds.size === 1 && hooks.testIds.size > 0) {
    const [onlyOp] = operationIds;
    for (const tid of hooks.testIds) addToSetMap(opToTestIds, onlyOp, tid);
  }
  return {
    contract: problems.length
      ? null
      : {
          file,
          version: isV2 ? "2" : "1",
          story_ids: storyIds,
          operation_ids: operationIds,
          write_operation_ids: writeOperationIds,
          ui_test_ids: hooks.testIds,
          required_labels: hooks.labels,
          label_to_test_ids: hooks.labelToTestIds,
          op_to_test_ids: opToTestIds,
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
  const bindings = [];
  const bindingsByTr = new Map();
  const hooksByOp = new Map();
  const bindingsByUc = new Map();

  for (const row of Array.isArray(data.test_bindings) ? data.test_bindings : []) {
    if (!isObject(row)) continue;
    const rawTr = row.test_row_id || row.tr_id;
    const tr = typeof rawTr === "string" && TR_ID_RE.test(rawTr.trim()) ? rawTr.trim() : null;
    if (tr) trIds.add(tr);
    const surface = typeof row.surface === "string" && row.surface.trim() ? row.surface.trim() : null;
    const rawOp = row.operation_id || row.contract_id;
    const operationId = typeof rawOp === "string" && rawOp.trim() ? rawOp.trim() : null;
    const rawPage = row.ui_page || row.page || row.route_path;
    const uiPage = typeof rawPage === "string" && rawPage.trim() ? rawPage.trim() : null;
    const rawTid = row.ui_test_id || row.test_id;
    const uiTestId = typeof rawTid === "string" && TEST_ID_RE.test(rawTid.trim()) ? rawTid.trim() : null;
    const rowUcs = nonEmptyStrings(row.use_case_ids || row.use_cases).map((uc) => uc.trim());
    const binding = {
      tr_id: tr,
      surface,
      operation_id: operationId,
      ui_page: uiPage,
      ui_test_id: uiTestId,
      use_case_ids: rowUcs,
    };
    bindings.push(binding);
    if (tr) {
      const list = bindingsByTr.get(tr) || [];
      list.push(binding);
      bindingsByTr.set(tr, list);
    }
    if (operationId && uiTestId) {
      addToSetMap(hooksByOp, operationId, uiTestId);
    }
    for (const uc of rowUcs) {
      useCaseIds.add(uc);
      recordUcBinding(bindingsByUc, uc, binding);
    }
  }

  for (const feat of Array.isArray(data.features) ? data.features : []) {
    if (!isObject(feat)) continue;
    const featUcs = nonEmptyStrings(feat.use_case_ids || feat.use_cases).map((uc) => uc.trim());
    for (const uc of featUcs) useCaseIds.add(uc);
    for (const st of nonEmptyStrings(feat.story_ids)) storyIds.add(st.trim());
    const subFeatures = Array.isArray(feat.sub_features) ? feat.sub_features.filter(isObject) : [];
    const sfDeclaredUcs = new Set();
    for (const sf of subFeatures) {
      for (const uc of nonEmptyStrings(sf.use_case_ids || sf.use_cases)) {
        const trimmed = uc.trim();
        useCaseIds.add(trimmed);
        sfDeclaredUcs.add(trimmed);
      }
    }
    for (const sf of subFeatures) {
      const sfTrs = nonEmptyStrings(sf.test_row_ids || sf.tr_ids)
        .map((tr) => tr.trim())
        .filter((tr) => TR_ID_RE.test(tr));
      for (const tr of sfTrs) trIds.add(tr);
      const sfUcs = nonEmptyStrings(sf.use_case_ids || sf.use_cases).map((uc) => uc.trim());
      if (sfUcs.length > 0) {
        for (const uc of sfUcs) {
          for (const tr of sfTrs) {
            const rows = bindingsByTr.get(tr) || [];
            if (rows.length === 0) {
              ensureUcBinding(bindingsByUc, uc).trs.add(tr);
            } else {
              for (const b of rows) recordUcBinding(bindingsByUc, uc, b);
            }
          }
        }
      } else {
        for (const uc of featUcs) {
          if (sfDeclaredUcs.has(uc)) continue;
          for (const tr of sfTrs) {
            const rows = bindingsByTr.get(tr) || [];
            if (rows.length === 0) {
              ensureUcBinding(bindingsByUc, uc).trs.add(tr);
            } else {
              for (const b of rows) {
                if (b.use_case_ids.length > 0 && !b.use_case_ids.includes(uc)) continue;
                recordUcBinding(bindingsByUc, uc, b);
              }
            }
          }
        }
      }
    }
  }
  if (trIds.size === 0 && useCaseIds.size === 0 && !Array.isArray(data.features)) {
    problems.push(`${file}: expected verification-pack features or test_bindings`);
  }
  return {
    pack: problems.length
      ? null
      : {
          file,
          tr_ids: trIds,
          use_case_ids: useCaseIds,
          story_ids: storyIds,
          bindings,
          hooks_by_op: hooksByOp,
          bindings_by_uc: bindingsByUc,
        },
    problems,
  };
}

function loadContractIndex(contractFiles = [], packFile = null) {
  const problems = [];
  const allStories = new Set();
  const allOps = new Set();
  const writeOps = new Set();
  const allHooks = new Set();
  const allTrs = new Set();
  const allUcs = new Set();
  const testIdsByLabel = new Map();
  const hooksByOp = new Map();
  const contractHooksByOp = new Map();
  const bindingsByUc = new Map();

  const seenFiles = new Set();
  const uniqueContractFiles = [];
  for (const rawFile of Array.isArray(contractFiles) ? contractFiles : []) {
    if (typeof rawFile !== "string" || !rawFile.trim()) continue;
    const trimmed = rawFile.trim();
    const key = path.resolve(trimmed);
    if (seenFiles.has(key)) continue;
    seenFiles.add(key);
    uniqueContractFiles.push(trimmed);
  }

  let loadedContracts = 0;
  for (const file of uniqueContractFiles) {
    const { contract, problems: p } = readInterfaceContract(file);
    problems.push(...p);
    if (!contract) continue;
    loadedContracts += 1;
    contract.story_ids.forEach((s) => allStories.add(s));
    contract.operation_ids.forEach((o) => allOps.add(o));
    contract.write_operation_ids.forEach((o) => writeOps.add(o));
    contract.ui_test_ids.forEach((t) => allHooks.add(t));
    mergeSetMaps(testIdsByLabel, contract.label_to_test_ids);
    mergeSetMaps(hooksByOp, contract.op_to_test_ids);
    if (contract.ui_test_ids.size > 0) {
      for (const op of contract.operation_ids) {
        for (const tid of contract.ui_test_ids) addToSetMap(contractHooksByOp, op, tid);
      }
    }
  }

  let loadedPack = false;
  if (typeof packFile === "string" && packFile.trim()) {
    const { pack, problems: p } = readVerificationPack(packFile.trim());
    problems.push(...p);
    if (pack) {
      loadedPack = true;
      pack.tr_ids.forEach((t) => allTrs.add(t));
      pack.use_case_ids.forEach((u) => allUcs.add(u));
      pack.story_ids.forEach((s) => allStories.add(s));
      mergeSetMaps(hooksByOp, pack.hooks_by_op);
      for (const [uc, entry] of pack.bindings_by_uc.entries()) {
        const target = ensureUcBinding(bindingsByUc, uc);
        entry.hooks.forEach((h) => target.hooks.add(h));
        entry.ops.forEach((o) => target.ops.add(o));
        entry.trs.forEach((t) => target.trs.add(t));
      }
    }
  }

  return {
    problems,
    loadedContracts,
    loadedPack,
    allStories,
    allOps,
    writeOps,
    allHooks,
    allTrs,
    allUcs,
    testIdsByLabel,
    hooksByOp,
    contractHooksByOp,
    bindingsByUc,
  };
}

function traceProblems({ findings = [], contractFiles = [], packFile = null }) {
  const { problems, loadedContracts, loadedPack, allStories, allOps, allHooks, allTrs, allUcs } = loadContractIndex(contractFiles, packFile);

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

function hasMatchingBlockedDefectFinding(walk, findings = []) {
  if (!Array.isArray(findings) || !findings.length) return false;
  const walkUcs = nonEmptyStrings(walk?.trace?.use_case_ids);
  const walkTrs = nonEmptyStrings(walk?.trace?.tr_ids);
  const walkOps = nonEmptyStrings(walk?.trace?.operation_ids);
  return findings.some((f) => {
    if (!isObject(f)) return false;
    if (!Number.isInteger(f.severity) || f.severity < 3) return false;
    if (typeof f.defect_tag !== "string" || !DEFECT_TAGS.has(f.defect_tag)) return false;
    const fUcs = new Set(nonEmptyStrings(f.use_case_ids));
    const fTrs = new Set(nonEmptyStrings(f.tr_ids));
    if (walkUcs.length > 0 || walkTrs.length > 0) {
      const ucOverlap = walkUcs.some((id) => fUcs.has(id));
      const trOverlap = walkTrs.some((id) => fTrs.has(id));
      if (!ucOverlap && !trOverlap) return false;
      if (walkUcs.length > 0 && fUcs.size > 0 && !ucOverlap) return false;
      if (walkTrs.length > 0 && fTrs.size > 0 && !trOverlap) return false;
      return true;
    }
    if (walkOps.length > 0 && typeof f.operation_id === "string") {
      return walkOps.includes(f.operation_id);
    }
    return true;
  });
}

function expectStatesFor(step, expStatesByStep) {
  const states = [];
  if (isObject(step.expectation) && typeof step.expectation.state === "string") {
    states.push(step.expectation.state);
  }
  if (typeof step.id === "string" && expStatesByStep.has(step.id)) {
    for (const st of expStatesByStep.get(step.id)) states.push(st);
  }
  return states;
}

function walkTraceProblems({ ledger, findings = [], contractFiles = [], packFile = null, skipContractProblems = false }) {
  const { problems: sourceProblems, writeOps } = loadContractIndex(contractFiles, packFile);
  const problems = skipContractProblems ? [] : [...sourceProblems];
  const walks = Array.isArray(ledger?.experiences) ? ledger.experiences : [];

  for (const entry of walks) {
    if (!isObject(entry)) continue;
    const name = typeof entry.name === "string" && entry.name ? entry.name : "unnamed";
    const variant = entry.size && entry.theme ? ` (${entry.size}/${entry.theme})` : "";
    const label = `walk ${name}${variant}`;
    const walkOps = nonEmptyStrings(entry.trace?.operation_ids);
    const claimedWriteOps = walkOps.filter((op) => writeOps.has(op));
    const coverageType = entry.coverage_type;

    if (coverageType === "render_only") {
      if (claimedWriteOps.length > 0) {
        problems.push(`${label}: render_only walk cannot claim write operation(s) ${claimedWriteOps.join(", ")}`);
      }
      continue;
    }

    if (coverageType === "blocked_by_product_defect") {
      if (!hasMatchingBlockedDefectFinding(entry, findings)) {
        problems.push(`${label}: blocked_by_product_defect walk requires a severity 3 or 4 finding with a valid defect_tag linked to its use_case_ids or tr_ids`);
      }
      continue;
    }

    const isPopulated = entry.trace?.state === "populated" || name.endsWith("-populated");
    const isTaskComplete = coverageType === "task_complete";
    const needsWriteProof = claimedWriteOps.length > 0 && (isPopulated || isTaskComplete);
    if (!needsWriteProof && !isTaskComplete) continue;

    const activeSteps = (Array.isArray(entry.steps) ? entry.steps : []).filter((s) => isObject(s) && !s.skipped && s.do !== "setup");
    const firstMutIdx = activeSteps.findIndex((s) => MUTATING_STEP_KINDS.has(s.do));
    const kindLabel = needsWriteProof ? `write walk (${claimedWriteOps.join(", ")})` : "task_complete walk";

    if (firstMutIdx === -1) {
      problems.push(`${label}: ${kindLabel} must execute at least one mutating step (click, type, or select)`);
      continue;
    }

    const expStatesByStep = new Map();
    for (const ex of Array.isArray(entry.expectations) ? entry.expectations : []) {
      if (!isObject(ex) || typeof ex.step !== "string") continue;
      const list = expStatesByStep.get(ex.step) || [];
      list.push(ex.state);
      expStatesByStep.set(ex.step, list);
    }

    const reloadIdx = activeSteps.findIndex((s, idx) => idx > firstMutIdx && s.do === "reload");
    if (needsWriteProof) {
      if (reloadIdx === -1) {
        problems.push(`${label}: ${kindLabel} requires a reload step after its mutating action`);
        continue;
      }
      const postReloadExpects = activeSteps.slice(reloadIdx + 1).filter((s) => s.do === "expect");
      if (!postReloadExpects.length) {
        problems.push(`${label}: ${kindLabel} requires an expect step after reload`);
        continue;
      }
    } else {
      const anchorIdx = reloadIdx !== -1 ? reloadIdx : firstMutIdx;
      const postExpects = activeSteps.slice(anchorIdx + 1).filter((s) => s.do === "expect");
      if (!postExpects.length) {
        problems.push(`${label}: ${kindLabel} requires a post-action expect step`);
        continue;
      }
    }

    const postActionExpects = activeSteps.slice(firstMutIdx + 1).filter((s) => s.do === "expect");
    for (const step of postActionExpects) {
      const states = expectStatesFor(step, expStatesByStep);
      if (!states.length) {
        problems.push(`${label}: post-action expect step "${step.id || "?"}" has no recorded passing outcome`);
      } else if (states.some((st) => st !== "pass")) {
        const bad = states.find((st) => st !== "pass");
        problems.push(`${label}: post-action expect step "${step.id || "?"}" did not pass (state: ${bad})`);
      }
    }
  }

  return problems;
}

module.exports = {
  DEFECT_TAGS,
  WRITE_METHODS,
  MUTATING_STEP_KINDS,
  readInterfaceContract,
  readVerificationPack,
  loadContractIndex,
  traceProblems,
  walkTraceProblems,
  hasMatchingBlockedDefectFinding,
};
