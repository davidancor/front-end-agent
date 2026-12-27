// The step table. Each kind maps to its cost and its action. Acting kinds share one pipeline:
// find the target, read its state, guard, scroll it into view, act, screenshot.
const path = require("path");
const { COSTS, effectOf, flagsFor, judge } = require("./ledger");
const { probeInPage, scrollToTarget, readInPage, focusTarget } = require("./driver/locator");
const F = require("./page-facts");

const LOCATE_TIMEOUT_MS = 5000;
const POLL_MS = 100;
const SETTLE_POLL_MS = 100;
const SETTLE_MAX_MS = 1500;
const READ_CAP = 300;
const CASE_LABELS = ["empty", "too-low", "too-high", "negative", "decimal"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function refuseSubmit(ctx, step, facts) {
  if (facts.submit && !ctx.exp.allow_submit) {
    throw new Error(`step ${step.id}: the click on ${JSON.stringify(step.on)} was refused because it is a submit control. Set "allow_submit": true in the experience to allow it.`);
  }
}

const KINDS = {
  setup: { run: runSetup },
  reload: { run: async (ctx) => { await ctx.page.reload({ preserveSession: true }); return {}; } },
  click: { cost: COSTS.click, guard: refuseSubmit, act: async ({ page, handle }) => ({ effect: await tapAndMeasure(page, handle) }) },
  type: { cost: COSTS.type, act: async ({ page, handle, step, facts }) => {
    if (!facts.focused) await page.click(handle);
    await page.type(step.text);
  } },
  clear: { cost: COSTS.clear, act: async ({ page, handle, facts }) => {
    if (!facts.focused) await page.click(handle);
    if (facts.value_length > 0) await page.clear(handle);
  } },
  select: { cost: COSTS.select, act: ({ page, handle, step }) => page.select(handle, step.value) },
  press: { cost: COSTS.press, act: ({ page, step }) => page.press(step.key) },
  scroll: { cost: COSTS.scroll, act: async ({ page, step }) => ({ moved: await page.scroll(step.px) }) },
  wait: { run: async (ctx, step) => {
    await sleep(step.ms);
    return {};
  } },
  shot: { run: async (ctx) => ({ screenshot: await shoot(ctx, "shot") }) },
  expect: { run: runExpect },
  cases: { run: runCases },
};

const sameFacts = (a, b) => Object.keys(a).every((key) => a[key] === b[key]);

// A read that fails while the page navigates is tried again until the cap.
async function readFacts(page, deadline) {
  try {
    return await page.effectFacts();
  } catch (e) {
    if (Date.now() >= deadline) throw e;
    return null;
  }
}

// Waits for the first change, then until two reads in a row agree, so a slow reply is not called dead.
// The cap stops a page that never rests. first_change_ms is null when nothing changed.
async function settledFacts(page, before) {
  const start = Date.now();
  const deadline = start + SETTLE_MAX_MS;
  let last = null;
  let firstChange = null;
  while (Date.now() < deadline) {
    await sleep(SETTLE_POLL_MS);
    const next = await readFacts(page, deadline);
    if (!next) continue;
    if (before && firstChange === null && !sameFacts(before, next)) firstChange = Date.now() - start;
    const stillWaiting = Boolean(before) && firstChange === null;
    if (!stillWaiting && last && sameFacts(last, next)) return { facts: next, first_change_ms: firstChange };
    last = next;
  }
  if (!last) return { facts: await readFacts(page, deadline), first_change_ms: firstChange };
  return { facts: last, first_change_ms: firstChange };
}

// The caller runs the returned function after the click. It is true when a busy cue is up 400 ms later.
// A shimmer or a spinner counts. A static gray block does not. A spinner with no text still counts.
async function busyAt400(page) {
  const cueInPage = function () {
    const loops = document.getAnimations().filter((a) => {
      const timing = a.effect && a.effect.getTiming && a.effect.getTiming();
      return a.playState === "running" && timing && timing.iterations === Infinity;
    }).length;
    return { loops, marked: document.querySelector('[aria-busy="true"], [role="progressbar"], progress') !== null };
  };
  const prior = await page.evaluate(cueInPage);
  return async function () {
    await sleep(400);
    try {
      const now = await page.evaluate(cueInPage);
      return now.loops > prior.loops || now.marked;
    } catch (e) {
      if (!/destroyed|navigat|closed|detached/i.test(String(e && e.message))) throw e;
      return false;
    }
  };
}

// The handle is already in view. The target takes focus first, as the browser does, so focus alone never counts as an effect.
async function tapAndMeasure(page, handle) {
  await page.evaluateOn(handle, focusTarget);
  const before = await page.effectFacts();
  const afterClick = await busyAt400(page);
  await page.click(handle);
  const busy = afterClick();
  const settled = await settledFacts(page, before);
  return { ...effectOf(before, settled.facts), first_change_ms: settled.first_change_ms, busy_at_400: await busy };
}

async function shoot(ctx, label) {
  const name = `${String(++ctx.shots).padStart(2, "0")}-${label}.png`;
  await ctx.page.screenshot(path.join(ctx.runDir, ctx.relDir, name));
  return path.join(ctx.relDir, name);
}

async function locateOrWait(page, step) {
  const deadline = Date.now() + LOCATE_TIMEOUT_MS;
  for (;;) {
    const handle = await page.locate(step.on, { visible: true });
    if (handle) return handle;
    if (Date.now() >= deadline) throw new Error(`step ${step.id}: no visible element for ${JSON.stringify(step.on)} after ${LOCATE_TIMEOUT_MS} ms`);
    await sleep(POLL_MS);
  }
}

function targetRecord(f) {
  return { width: f.width, height: f.height, font_size: f.font_size, y: f.y, autocomplete: f.autocomplete, inputmode: f.inputmode, had_value: f.had_value, transition_ms: f.transition_ms, ad_look: f.ad_look };
}

async function perform({ ctx, step, kind, scope }) {
  const { page } = ctx;
  const handle = step.on ? await locateOrWait(page, step) : null;
  let facts = null;
  let scrolled = 0;
  let acted;
  try {
    if (handle) {
      facts = { ...(await page.evaluateOn(handle, probeInPage)), ad_look: await page.evaluateOn(handle, F.adLook) };
      kind.guard?.(ctx, step, facts);
      scrolled = await page.evaluateOn(handle, scrollToTarget);
      if (!Number.isFinite(scrolled) || scrolled < 0) throw Error("Missing target scroll measurement");
    }
    acted = await kind.act({ page, handle, step, facts });
  } finally {
    if (handle) await handle.dispose().catch(() => {});
  }
  return {
    ...kind.cost(step, facts),
    scroll_px: scrolled + (acted?.moved || 0),
    target: facts && targetRecord(facts),
    flags: flagsFor({ step, facts, size: ctx.size, scrolled, effect: acted?.effect }),
    ...(acted?.effect && { effect: acted.effect, first_change_ms: acted.effect.first_change_ms, busy_at_400: acted.effect.busy_at_400 }),
    screenshot: scope.setup ? null : await shoot(ctx, step.do),
  };
}

// A stored value is cut at READ_CAP characters. Patterns are tested against the full text first.
const capped = (value) => (value.length > READ_CAP ? `${value.slice(0, READ_CAP)}…` : value);

async function readOne(page, spec) {
  const handle = await page.locate(spec);
  if (!handle) return "";
  try {
    return await page.evaluateOn(handle, readInPage, spec.prop);
  } finally {
    await handle.dispose().catch(() => {});
  }
}

async function readAll(ctx) {
  const reads = {};
  for (const [name, spec] of Object.entries(ctx.exp.read || {})) reads[name] = capped(await readOne(ctx.page, spec));
  return reads;
}

const picked = (step, keys) => Object.fromEntries(keys.filter((k) => step[k] !== undefined).map((k) => [k, step[k]]));

async function runExpect(ctx, step) {
  const value = await readOne(ctx.page, ctx.exp.read[step.read]);
  const state = judge(step, value);
  const expectation = { step: step.id, read: step.read, value: capped(value), matches: step.matches, state, ...picked(step, ["today", "open", "should", "today_is"]) };
  ctx.expectations.push(expectation);
  if (state === "pass" && step.open !== undefined) ctx.notes.push(`${step.id}: fixed, remove the open mark`);
  return { expectation, ...picked(step, ["should", "today_is"]) };
}

function validateSetup(step) {
  if (step.do === "wait") return;
  if (step.do !== "setup" || !step.steps?.length) throw new Error("Setup may only wait for declared fixture preparation");
  step.steps.forEach(validateSetup);
}

async function readProof(page, fields) {
  return page.evaluate((specs) => Object.fromEntries(Object.entries(specs).map(([key, { css, value }]) => {
    const elements = document.querySelectorAll(css);
    const el = elements[0];
    const actual = el?.innerText?.trim();
    const observed = elements.length === 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && actual === value;
    return [key, observed ? actual : null];
  })), fields);
}

function firstVisitInPage({ banner, accept, reject, mode }) {
  const banners = document.querySelectorAll(banner);
  if (mode === "dismissed") return [...banners].every((el) => !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  if (mode !== "choices") return banners.length === 0;
  const buttons = [accept, reject].map((selector) => [...document.querySelectorAll(selector)]);
  function reachable(el) {
    if (!el || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.matches(":disabled,[aria-disabled=true]")) return false;
    const r = el.getBoundingClientRect();
    const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    return r.width > 0 && r.height > 0 && el.contains(document.elementFromPoint(x, y));
  }
  return banners.length === 1 && buttons.every(([el, duplicate]) => !duplicate && banners[0].contains(el) && reachable(el) &&
    Boolean((el.getAttribute("aria-label") || el.innerText || el.value || "").trim())) && buttons[0][0] !== buttons[1][0];
}

async function firstVisit(page, spec) {
  if (!await page.evaluate(firstVisitInPage, spec)) throw new Error("Uncertain first-visit consent coverage");
  if (spec.mode === "choices") return { mode: spec.mode, choices: ["accept", "reject"] };
  if (spec.mode === "returning") {
    const proof = await readProof(page, { prior: spec.prior });
    if (!proof.prior) throw new Error("Prior consent fixture evidence is missing");
    return { mode: spec.mode, prior: proof.prior };
  }
  return { mode: spec.mode };
}

function validateVerification(exp, auth) {
  exp.steps.filter((s) => s.do === "setup").forEach(validateSetup);
  const proof = exp.verification;
  if (!proof) return;
  const steps = exp.steps;
  const ids = steps.map((s) => s.id);
  if (new Set(ids).size !== ids.length) throw new Error("Ambiguous verification step IDs");
  if (Boolean(proof.start) !== Boolean(auth)) throw new Error("Signed-in proof requires authenticated actor and workspace");
  const consent = proof.first_visit;
  if (consent.mode === "choices") {
    const action = steps.find((s) => !["setup", "wait", "shot", "expect"].includes(s.do));
    if (action?.id !== consent.step || action.do !== "click" || action.only || action.on.css !== consent[consent.choice]) {
      throw new Error("Consent choice must be the first customer action");
    }
  }
  let previous = -1;
  for (const spec of proof.outcomes) {
    const index = ids.indexOf(spec.step);
    const step = steps[index];
    if (index <= previous || step.only || step.do === "setup") throw new Error("Missing or unordered outcome step");
    previous = index;
    if (spec.kind === "persisted") {
      const save = ids.indexOf(spec.save);
      if (!auth || step.do !== "reload" || save < 0 || save >= index ||
          !["click", "press"].includes(steps[save].do) || steps[save].only ||
          !["actor", "workspace", "provider", "object", "outcome"].every((key) => spec.fields[key]) ||
          !["actor", "workspace"].every((key) => spec.fields[key].value === proof.start[key].value)) {
        throw new Error("Persisted outcome requires authenticated identity, save and subsequent reload");
      }
    } else if (spec.kind !== "state" && !["click", "press"].includes(step.do)) {
      throw new Error("Navigation outcome requires a triggering customer action");
    }
  }
}

function approvedFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, spec.value]));
}

function publicDestination(value, approved) {
  if (!value) return null;
  const actual = new URL(value);
  const expected = new URL(approved);
  if (!["http:", "https:"].includes(actual.protocol) || actual.username || actual.password ||
      actual.origin !== expected.origin || actual.pathname !== expected.pathname) return null;
  for (const name of new Set(expected.searchParams.keys())) {
    if (JSON.stringify(actual.searchParams.getAll(name)) !== JSON.stringify(expected.searchParams.getAll(name))) return null;
  }
  if (expected.hash && actual.hash !== expected.hash) return null;
  return expected.href;
}

async function observeOutcome(page, spec, baseline, base) {
  const deadline = Date.now() + LOCATE_TIMEOUT_MS;
  const expected = approvedFields(spec.fields);
  do {
    await page.followPopup(baseline.document);
    const after = await page.documentProof().catch(() => null);
    if (!after) { await sleep(POLL_MS); continue; }
    const changedDocument = after.tab !== baseline.document.tab || after.document !== baseline.document.document;
    const fields = await readProof(page, spec.fields).catch(() => null);
    const settled = fields && await page.documentProof().catch(() => null);
    if (settled && settled.tab === after.tab && settled.document === after.document && settled.url === after.url && Object.keys(expected).every((key) => fields[key] === expected[key])) {
      if (spec.kind === "state" && !changedDocument && after.url === baseline.document.url && Object.values(baseline.fields).includes(null)) return { fields };
      if (spec.kind === "persisted" && changedDocument && after.tab === baseline.document.tab && after.loaded &&
          after.status >= 200 && after.status < 300) return { fields, reloaded: true };
      if (spec.destination) {
        const approved = new URL(spec.destination, base).href;
        const destination = publicDestination(after.url, approved);
        if (destination && spec.kind === "same-document" && !changedDocument && !publicDestination(baseline.document.url, approved)) {
          return { fields, navigation: { kind: spec.kind, destination, tab: after.tab } };
        }
        const documentDestination = new URL(approved);
        documentDestination.hash = "";
        if (destination && spec.kind === "document" && changedDocument && after.loaded &&
            publicDestination(after.documentUrl, documentDestination.href) && after.status >= 200 && after.status < 300 &&
            (!after.response || (after.response.status === after.status && publicDestination(after.response.url, documentDestination.href)))) {
          return { fields, navigation: { kind: spec.kind, destination, status: after.status, tab: after.tab },
            resourceFailures: after.resourceFailures.filter((r) => new URL(r.url).origin === new URL(base).origin)
              .map((r) => `${r.status} ${new URL(r.url).pathname}`) };
        }
      }
    }
    await sleep(POLL_MS);
  } while (Date.now() < deadline);
  throw new Error(`Missing or incorrect ${spec.kind} outcome at ${spec.step}`);
}

async function runSetup(ctx, step) {
  validateSetup(step);
  const steps = [];
  for (const [i, sub] of step.steps.entries()) {
    steps.push(await execStep(ctx, { id: `${step.id}.${i + 1}`, ...sub }, { setup: true }));
  }
  return { steps, verified_preparation: true };
}

function caseValues({ min, max }) {
  return ["", String(min - 1), String(max + 1), "-5", String((min + max) / 2 + 0.5)];
}

async function runCases(ctx, step) {
  const walks = [];
  for (const [i, value] of caseValues(step).entries()) {
    const label = CASE_LABELS[i];
    const id = `${step.id}.${label}`;
    const steps = [];
    for (const sub of [{ do: "clear", on: step.on }, { do: "type", on: step.on, text: value }, { do: "press", key: "Tab" }]) {
      steps.push(await execStep(ctx, { id: `${id}.${sub.do}`, ...sub }, {}));
    }
    const reads = await readAll(ctx);
    steps.push(await execStep(ctx, { id: `${id}.shot`, do: "shot" }, {}));
    walks.push({ label, value, steps, reads, screenshot: steps[steps.length - 1].screenshot });
  }
  return { walks };
}

function skippedRecord(step) {
  return {
    id: step.id,
    do: step.do,
    on: step.on || null,
    ...(Array.isArray(step.operation_ids) && { operation_ids: step.operation_ids }),
    ...(Array.isArray(step.use_case_ids) && { use_case_ids: step.use_case_ids }),
    clicks: 0,
    keys: 0,
    scroll_px: 0,
    target: null,
    flags: [],
    console_errors: [],
    failed_requests: [],
    reads: {},
    screenshot: null,
    skipped: `only ${step.only}`,
  };
}

async function runStep(ctx, step, scope) {
  if (step.only && step.only !== ctx.size.name) return skippedRecord(step);
  const kind = KINDS[step.do];
  const body = kind.act ? await perform({ ctx, step, kind, scope }) : await kind.run(ctx, step);
  const events = ctx.page.drain();
  return {
    id: step.id,
    do: step.do,
    on: step.on || null,
    ...(Array.isArray(step.operation_ids) && { operation_ids: step.operation_ids }),
    ...(Array.isArray(step.use_case_ids) && { use_case_ids: step.use_case_ids }),
    clicks: 0,
    keys: 0,
    scroll_px: 0,
    target: null,
    flags: [],
    ...body,
    console_errors: events.console_errors,
    failed_requests: events.failed_requests,
    reads: await readAll(ctx),
    screenshot: body.screenshot || null,
  };
}

// A failure keeps the id of the innermost step, so a setup step or a case names itself.
async function execStep(ctx, step, scope) {
  try {
    return await runStep(ctx, step, scope);
  } catch (e) {
    e.stepId ||= step.id;
    throw e;
  }
}

// The screenshot of a failed walk, or null when the page is gone.
async function shootFailure(ctx) {
  try {
    return await shoot(ctx, "failed");
  } catch {
    return null;
  }
}

function makeContext({ page, size, exp, runDir, relDir }) {
  return { page, size, exp, runDir, relDir, shots: 0, expectations: [], notes: [] };
}

module.exports = { execStep, shootFailure, makeContext, tapAndMeasure, settledFacts, validateVerification, firstVisit, readProof, approvedFields, publicDestination, observeOutcome };
