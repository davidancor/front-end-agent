// What each fixture experience must produce. Each verify function throws on the first mismatch.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const PASSES = require("./pass-checks");
const BLUR = require("./blur-checks");

const entriesOf = (run) => run.ledger.experiences;
const step = (entry, id) => entry.steps.find((s) => s.id === id);
const stopsOf = (e) => e.page.tab_order.stops.map((s) => s.id || s.text);
const HEADER_STOPS = ["Home", "Pricing", "Contact"];
const FORM_STOPS = ["weight", "plan", "email", "match", "Send"];

function verifyTabOrder(e, expected) {
  const where = `${e.size}-${e.theme}`;
  assert.deepStrictEqual(stopsOf(e), expected, `${where} tab order`);
  assert.strictEqual(e.page.tab_order.focusable, expected.length, `${where} focusable count`);
  assert.strictEqual(e.page.tab_order.ended, "wrapped", `${where} tab walk ended`);
  assert.strictEqual(e.page.tab_order.hidden_under_header.length, 0, `${where} nothing hidden under the header`);
}

function verifyOwnWeight(run) {
  assert.strictEqual(entriesOf(run).length, 4, "four walks, two sizes by two themes");
  assert.deepStrictEqual(run.ledger.theme_changes_page, { phone: true, desktop: true }, "the fixture changes with the theme");
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    assert.strictEqual(e.totals.clicks, 4, `${where} clicks`);
    assert.strictEqual(e.totals.keys, 7, `${where} keys`);
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["pass", "pass"], `${where} expectations`);
    assert.strictEqual(e.budget.over.length, 0, `${where} over baseline`);
    const last = step(e, "s6");
    assert.ok(last.scroll_px > 0, `${where} last click scroll_px`);
    assert.ok(last.flags.includes("below-first-screen"), `${where} below-first-screen`);
    assert.strictEqual(last.flags.includes("small-target"), e.size === "phone", `${where} small-target only on phone`);
    verifyTabOrder(e, [...HEADER_STOPS, ...FORM_STOPS]);
    assert.strictEqual(step(e, "s0").clicks, 0, `${where} setup adds nothing`);
    assert.strictEqual(step(e, "s0").steps[0].clicks, 1, `${where} setup click is still logged`);
    assert.strictEqual(step(e, "s0").steps[0].on.label, "the cookie button", `${where} the target label is in the ledger`);
  }
}

function verifyEmptyWeight(run) {
  for (const e of entriesOf(run)) {
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["known", "known"], `${e.size}-${e.theme} states`);
    verifyTabOrder(e, [...HEADER_STOPS, "cookie-ok", ...FORM_STOPS]);
    const first = e.expectations[0];
    assert.strictEqual(first.should, "When the weight box is empty, the page asks for a weight from 90 to 700.", "should is copied to the expectation");
    assert.strictEqual(first.today_is, "It says nothing.", "today_is is copied to the expectation");
    assert.strictEqual(step(e, "s3").should, first.should, "should is copied to the step");
    assert.strictEqual(step(e, "s3").today_is, first.today_is, "today_is is copied to the step");
  }
}

function verifyDrifted(run) {
  for (const e of entriesOf(run)) {
    assert.strictEqual(e.status, "approved");
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["drifted"]);
  }
}

function verifyProposedDrift(run) {
  for (const e of entriesOf(run)) {
    assert.strictEqual(e.status, "proposed");
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["drifted"], "the drift is still reported");
  }
}

function verifyOverBaseline(run) {
  for (const e of entriesOf(run)) {
    assert.deepStrictEqual(e.budget.over, [{ metric: "clicks", baseline: 3, actual: 4 }], `${e.size}-${e.theme} over`);
  }
}

function verifyCases(run) {
  const clamped = ["90", "90", "700", "90", "395.5"];
  for (const e of entriesOf(run)) {
    const { walks } = step(e, "s1");
    assert.deepStrictEqual(walks.map((w) => w.value), ["", "89", "701", "-5", "395.5"], "typed values");
    assert.deepStrictEqual(walks.map((w) => w.reads.weight), clamped, "weight after blur");
    for (const w of walks) {
      assert.ok(w.reads.result !== undefined, `${w.label} has a read`);
      assert.ok(fs.existsSync(path.join(run.line.run_dir, w.screenshot)), `${w.label} screenshot on disk`);
    }
  }
}

function verifyBadSchema(run, out) {
  assert.ok(run.stderr.includes("bad-schema.json"), "message names the file");
  assert.ok(run.stderr.includes("matches"), "message names the field");
  assert.strictEqual(run.stdout.trim(), "", "nothing on stdout");
  assert.strictEqual(fs.readdirSync(out).length, 0, "no run folder, so Chrome never opened");
}

function verifySubmit(run) {
  assert.ok(/submit/i.test(run.stderr) && /refused/i.test(run.stderr), `message says the submit was refused: ${run.stderr.trim()}`);
  assert.ok(run.ledger, "a refused submit ends its own walk and the ledger is still written");
  assert.strictEqual(run.ledger.result.errors, entriesOf(run).length, "every walk of the file failed");
  for (const e of entriesOf(run)) {
    assert.strictEqual(e.error.step, "s1");
    assert.ok(/submit/i.test(e.error.message) && /refused/i.test(e.error.message), "the error holds the message");
    assert.ok(fs.existsSync(path.join(run.line.run_dir, e.error.screenshot)), "a screenshot of the failure is saved");
  }
}

function verifyAnalytics(run) {
  for (const e of entriesOf(run)) {
    assert.ok(e.blocked_requests >= 1, `${e.size}-${e.theme} counts a blocked request`);
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["pass"], "the tag manager script never loaded");
  }
}

function verifyFlags(run) {
  const flags = (e, id) => step(e, id).flags;
  for (const e of entriesOf(run)) {
    const phone = e.size === "phone";
    assert.ok(Array.isArray(e.flags), "a walk entry carries its own flags list");
    assert.ok(flags(e, "s1").includes("retyped-default"), "clear on a field that held a value");
    assert.strictEqual(flags(e, "s1").includes("zoom-on-focus"), phone, "15 px weight field zooms on phone only");
    assert.ok(flags(e, "s2").includes("no-autocomplete"), "text input without autocomplete");
    assert.ok(flags(e, "s2").includes("digits-on-text-keyboard"), "digits typed into a text input");
    assert.ok(!flags(e, "s2").includes("zoom-on-focus"), "16 px email field does not zoom");
  }
}

function verifyReads(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    assert.deepStrictEqual(e.expectations.map((x) => x.state), ["pass", "pass", "known", "pass"], `${where} states`);
    assert.strictEqual(e.expectations[0].value, "Seen text", "script, style, and hidden text stay out of a read");
    assert.strictEqual(e.expectations[1].value, "PROJECTED AT WEEK 72", "a read is the text as the CSS shows it");
    const long = e.expectations[3].value;
    assert.ok(long.length <= 301 && long.endsWith("…"), `${where} a stored value is cut at 300 characters, got ${long.length}`);
    for (const s of e.steps) assert.ok(s.reads.long.length <= 301, `${where} ${s.id} stores a capped read`);
    assert.ok(stopsOf(e).includes("cookie-ok"), `${where} storage from an earlier walk did not carry over`);
  }
}

function verifyTabWidgets(run) {
  for (const e of entriesOf(run)) {
    const expected = ["First link", "Second link", "s1", "s2", "s3", "i1", "i2", "opaque", "Third link", "Fourth link"];
    assert.deepStrictEqual(stopsOf(e), expected, `${e.size}-${e.theme} shadow DOM and iframe controls are stops, an opaque iframe is one stop`);
    assert.strictEqual(e.page.tab_order.ended, "wrapped");
  }
}

function verifyTabTrap(run) {
  for (const e of entriesOf(run)) {
    const tab = e.page.tab_order;
    assert.deepStrictEqual(stopsOf(e), ["decline", "accept"], `${e.size}-${e.theme} the trap keeps focus on two controls`);
    assert.strictEqual(tab.focusable, 6, "six controls are focusable");
    assert.ok(tab.focusable > tab.stops.length, "the gap between focusable and reached shows the trap");
  }
}

function verifyOnly(run) {
  for (const e of entriesOf(run)) {
    const phone = e.size === "phone";
    const where = `${e.size}-${e.theme}`;
    const [s1, s2, , s4] = e.steps;
    assert.strictEqual(s1.skipped, phone ? undefined : "only phone", `${where} s1`);
    assert.strictEqual(s2.steps[0].skipped, phone ? "only desktop" : undefined, `${where} nested setup step`);
    assert.strictEqual(s4.skipped, phone ? "only desktop" : undefined, `${where} s4`);
    const skipped = phone ? [s2.steps[0], s4] : [s1];
    skipped.forEach((r) => assert.deepStrictEqual([r.clicks, r.keys, r.scroll_px, r.screenshot], [0, 0, 0, null], `${where} a skipped step adds nothing`));
    const want = phone ? { clicks: 2, keys: 3, steps: 2 } : { clicks: 1, keys: 3, steps: 2 };
    assert.deepStrictEqual({ clicks: e.totals.clicks, keys: e.totals.keys, steps: e.totals.steps }, want, `${where} totals`);
    assert.deepStrictEqual(e.expectations.map((x) => x.state), phone ? [] : ["pass"], `${where} expectations`);
  }
}

function verifyEffect(e) {
  const where = `${e.size}-${e.theme}`;
  const [first, second] = [step(e, "s1"), step(e, "s2")];
  assert.strictEqual(first.effect.before.focused, "button Open details", `${where} focused reads as role and name, as the locator does`);
  assert.deepStrictEqual(first.effect.changed, ["text_hash"], `${where} the first tap shows its text`);
  assert.ok(!first.flags.includes("no-effect"), `${where} the first tap has an effect`);
  assert.deepStrictEqual(second.effect.changed, [], `${where} the second tap changes nothing`);
  assert.ok(second.flags.includes("no-effect"), `${where} the second tap carries no-effect`);
}

function verifyJumpLinks(e) {
  const where = `${e.size}-${e.theme}`;
  const [form, end, wrapped, ...rest] = e.page.jump_links;
  assert.deepStrictEqual(form, { name: "Find out how much", href: "#form", target_top_px: 60, first_input_in_view: false }, `${where} the field sits below the fold after the jump`);
  assert.deepStrictEqual([end.name, end.href, end.first_input_in_view], ["Skip to the end", "#end", null], `${where} a target with no field has none to see`);
  assert.ok(end.target_top_px > 0, `${where} the page end cannot scroll to the top, got ${end.target_top_px}`);
  assert.deepStrictEqual([wrapped.name, wrapped.href, wrapped.target_top_px], ["jump to", "#end", end.target_top_px], `${where} a link that wraps over two lines is one row`);
  assert.strictEqual(rest.length, 0, `${where} a link to "#" or to a missing id is not listed`);
}

function verifyControlLabels(e) {
  const expected = [
    { name: "Open details", role: "button" },
    { name: "Find out how much", role: "link" },
    { name: "Skip to the end", role: "link" },
    { name: "jump to", role: "link" },
    { name: "Does nothing", role: "button" },
    { name: "Leave this page", role: "link" },
    { name: "Send", role: "button" },
    { name: "Email us", role: "link" },
  ];
  assert.deepStrictEqual(e.page.control_labels, expected, `${e.size}-${e.theme} visible links and buttons in document order`);
}

function sweepOf(run) {
  assert.ok(!run.problem, run.problem);
  assert.strictEqual(run.code, 0, `exit code, stderr: ${run.stderr.trim().slice(0, 300)}`);
  return JSON.parse(fs.readFileSync(path.join(run.line.run_dir, "sweep.json"), "utf8"));
}

function verifySweep(run) {
  const sweep = sweepOf(run);
  assert.ok(sweep.url.endsWith("/controls.html"), `the page that was swept: ${sweep.url}`);
  assert.strictEqual(sweep.size, "phone");
  const verdicts = Object.fromEntries(sweep.controls.map((c) => [c.name, c.verdict]));
  assert.deepStrictEqual(verdicts, { "Open details": "dead-after-first", "Find out how much": "ok", "Skip to the end": "ok", "jump to": "ok", "Does nothing": "dead", "Leave this page": "ok" });
  assert.deepStrictEqual(Object.keys(verdicts), ["Open details", "Find out how much", "Skip to the end", "jump to", "Does nothing", "Leave this page"], "document order, and a link that wraps is tapped where it is");
  assert.strictEqual(run.ledger.result.dead_controls, 2, "the ledger counts the verdicts other than ok");
  assert.strictEqual(run.ledger.driver.launches, 1, "the sweep opens no second browser");
}

function verifySweepTaps(run) {
  const row = (name) => sweepOf(run).controls.find((c) => c.name === name);
  const changed = (name) => [row(name).first, row(name).second, row(name).after_reload].map((tap) => tap.changed);
  assert.deepStrictEqual(changed("Open details"), [["text_hash"], [], ["text_hash"]], "works, then nothing, then works again after the reload");
  assert.deepStrictEqual(changed("Does nothing"), [[], [], []], "nothing on all three taps");
  const leave = row("Leave this page");
  assert.ok(leave.first.after.url.endsWith("/trap.html"), "the new address is in after");
  assert.deepStrictEqual([leave.second, leave.after_reload], [null, null], "a control that leaves the page is tapped once");
}

function verifySweepSkips(run) {
  const reasons = Object.fromEntries(sweepOf(run).skipped.map((s) => [s.name, s.reason]));
  assert.deepStrictEqual(reasons, { Send: "submit", "Email us": "leaves the browser" });
}

function verifySweepOnePage({ sweepTwoPages: run, twoPagesOut }) {
  assert.strictEqual(run.code, 2, "--sweep over two pages exits 2");
  assert.ok(run.stderr.includes("--sweep") && run.stderr.includes("/controls.html"), `the message names the flag and the pages: ${run.stderr.trim()}`);
  assert.strictEqual(fs.readdirSync(twoPagesOut).length, 0, "no run folder, so Chrome never opened");
}

function verifyNoSweep(run) {
  assert.strictEqual(run.ledger.result.dead_controls, null, "no sweep, no count");
  assert.ok(!fs.existsSync(path.join(run.line.run_dir, "sweep.json")), "no sweep.json without --sweep");
}

function verifyControls(run) {
  for (const e of entriesOf(run)) {
    verifyEffect(e);
    verifyJumpLinks(e);
    verifyControlLabels(e);
  }
}

function verifySettle(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const slow = step(e, "s1");
    const dead = step(e, "s2");
    assert.ok(!slow.flags.includes("no-effect"), `${where} a reply at 450 ms is a change`);
    assert.ok(slow.effect.changed.includes("text_hash"), `${where} the slow button changes its text`);
    assert.ok(slow.first_change_ms >= 400, `${where} first change at ${slow.first_change_ms} ms`);
    assert.ok(dead.flags.includes("no-effect"), `${where} a button that never changes is no-effect`);
    assert.strictEqual(dead.first_change_ms, null, `${where} no change records null`);
  }
}

function verifyAutocomplete(run) {
  for (const e of entriesOf(run)) {
    assert.ok(step(e, "s1").flags.includes("no-autocomplete"), `${e.size}-${e.theme} autocomplete off still blocks fill`);
  }
}

function verifyLayout(run) {
  const clean = ["Clean heading stays put", "Clean left", "Clean right", "Clean save", "Clean send"]
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`
    const seen = e.windows[0]
    assert.ok(seen && seen.layout, `${where} landing window layout`)
    const layout = seen.layout
    const tight = layout.edge_tight
    assert.strictEqual(tight.length, 1, `${where} edge_tight`)
    assert.ok(tight[0].text.includes("Touching edge"), `${where} edge_tight text`)
    assert.ok(tight[0].gap_px < 8, `${where} edge_tight gap ${tight[0].gap_px}`)
    assert.strictEqual(tight[0].selector, "#tight", `${where} edge_tight selector`)
    const fixed = layout.fixed_wrap
    assert.strictEqual(fixed.length, 1, `${where} fixed_wrap`)
    assert.ok(fixed[0].text.includes("Wraps inside"), `${where} fixed_wrap text`)
    assert.ok(fixed[0].lines >= 2, `${where} fixed_wrap lines ${fixed[0].lines}`)
    const lone = layout.lone_tile
    assert.strictEqual(lone.length, 1, `${where} lone_tile`)
    assert.ok(lone[0].text.includes("Lone tile"), `${where} lone_tile text`)
    assert.strictEqual(lone[0].columns, 2, `${where} lone_tile columns`)
    const uneven = layout.uneven_row
    assert.strictEqual(uneven.length, 1, `${where} uneven_row`)
    assert.ok(uneven[0].texts.some((text) => text.includes("more ago")), `${where} uneven_row text`)
    const heightGap = Math.max(...uneven[0].heights) - Math.min(...uneven[0].heights)
    assert.ok(heightGap > 8, `${where} uneven_row heights differ by ${heightGap}`)
    const orphan = layout.orphan_word
    assert.strictEqual(orphan.length, 2, `${where} orphan_word`)
    const onOrphan = orphan.find((item) => item.last_line === "14 days")
    const offOrphan = orphan.find((item) => item.last_line === "3 weeks")
    assert.ok(onOrphan, `${where} in-view orphan`)
    assert.strictEqual(onOrphan.in_view, true, `${where} in-view orphan is on screen`)
    assert.ok(offOrphan, `${where} off-screen orphan`)
    assert.strictEqual(offOrphan.in_view, false, `${where} off-screen orphan is below the viewport`)
    const mixed = layout.mixed_widths
    assert.strictEqual(mixed.length, 3, `${where} mixed_widths`)
    const onMixed = mixed.find((item) => item.buttons.some((button) => button.text.includes("Add a floor lamp")))
    const offMixed = mixed.find((item) => item.buttons.some((button) => button.text.includes("Add a desk light")))
    assert.ok(onMixed && offMixed, `${where} both button pairs`)
    for (const item of [onMixed, offMixed]) {
      const widths = item.buttons.map((button) => button.width_px)
      const widthGap = Math.max(...widths) - Math.min(...widths)
      assert.ok(widthGap > 8, `${where} mixed_widths differ by ${widthGap}`)
    }
    assert.strictEqual(onMixed.in_view, true, `${where} in-view buttons`)
    assert.strictEqual(offMixed.in_view, false, `${where} off-screen buttons`)
    assert.strictEqual(layout.tall_bar.length, 1, `${where} tall_bar`)
    const bar = layout.tall_bar[0]
    assert.strictEqual(bar.in_view, true, `${where} tall_bar is on screen`)
    assert.ok(bar.height_px > 0, `${where} tall_bar height`)
    assert.ok(bar.blocks.some((block) => block.lines >= 2 && block.text.includes("Started")), `${where} tall_bar wraps`)
    assert.strictEqual(layout.unlabeled_progress.length, 1, `${where} unlabeled_progress`)
    const progress = layout.unlabeled_progress[0]
    assert.strictEqual(progress.in_view, true, `${where} progress is on screen`)
    assert.ok(progress.height_px < 8 && progress.width_px > e.viewport.width / 2, `${where} progress is a hairline ${progress.width_px} by ${progress.height_px}`)
    assert.ok(seen.full_shot && seen.full_shot.endsWith("window-01-full.png"), `${where} full_shot`)
    assert.ok(fs.existsSync(path.join(run.line.run_dir, seen.full_shot)), `${where} full shot on disk`)
    const dumped = JSON.stringify(layout)
    assert.ok(!dumped.includes("Acme Example"), `${where} a borderless logo fires nothing`)
    for (const phrase of clean) assert.ok(!dumped.includes(phrase), `${where} layout omits ${phrase}`)
  }
  verifyRuleCards(run)
}

function verifyRuleCards(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const mixed = e.windows[0].layout.mixed_widths;
    const rule = mixed.find((item) => item.buttons.some((button) => button.text.includes("Shipping quote")));
    assert.ok(rule, `${where} mixed card with Shipping quote`);
    assert.ok(rule.buttons.some((button) => button.text.includes("Compare sizes")), `${where} Compare sizes shares the card`);
    assert.strictEqual(rule.buttons.length, 2, `${where} two buttons on the rule card`);
    const widths = rule.buttons.map((button) => button.width_px);
    const widthGap = Math.max(...widths) - Math.min(...widths);
    assert.ok(widthGap > 8, `${where} rule widths differ by ${widthGap}`);
    const dumped = JSON.stringify(mixed);
    assert.ok(!dumped.includes("Even save"), `${where} even card is not mixed`);
    assert.ok(!dumped.includes("Even send"), `${where} even send is not mixed`);
  }
}

function verifyLocatorControls(run) {
  for (const e of entriesOf(run).filter((entry) => entry.name === "ux-rules")) {
    const where = `${e.size}-${e.theme}`;
    const seen = e.windows[0];
    assert.ok(seen, `${where} first window`);
    const controls = seen.controls;
    assert.ok(controls.some((c) => typeof c.x === "number" && typeof c.y === "number" && typeof c.top === "number"), `${where} a control records x, y, and top`);
    assert.ok(controls.some((c) => c.checked === true), `${where} a control is on`);
    assert.ok(controls.some((c) => typeof c.href === "string"), `${where} a control has an href`);
    assert.strictEqual(typeof seen.focused, "string", `${where} focused`);
  }
}

function verifyChoices(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const choices = e.page.choices;
    assert.ok(choices.items.some((it) => /send me offers/i.test(it.name) && it.checked), `${where} ticked Send me offers`);
    assert.ok(choices.items.some((it) => /premium protection/i.test(it.name) && it.checked && it.price), `${where} priced ticked Premium Protection`);
    const plan = choices.groups.find((g) => g.name === "Plan");
    assert.ok(plan && plan.selected.length > 0, `${where} Plan has a selection`);
    const billing = choices.groups.find((g) => g.name === "Billing");
    assert.strictEqual(billing.none_selected, true, `${where} Billing none_selected`);
    const country = choices.items.find((it) => it.kind === "select" && it.name === "Country");
    assert.strictEqual(country.placeholder, true, `${where} Country is a placeholder`);
    const countryGroup = choices.groups.find((g) => g.kind === "select" && g.name === "Country");
    assert.strictEqual(countryGroup.options, 2, `${where} Country counts its options`);
    const shipping = choices.items.find((it) => it.kind === "select" && it.name === "Shipping");
    assert.ok(shipping.price, `${where} Shipping carries a price`);
    assert.ok(choices.marked.some((m) => m.name === "Pro"), `${where} marked Pro`);
    assert.ok(step(e, "s1").target.ad_look.flags.includes("looping-animation"), `${where} s1 loops`);
    assert.deepStrictEqual(step(e, "s2").target.ad_look.flags, [], `${where} s2 ad flags`);
  }
}

function verifyFirstPaint(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const paint = e.page.first_paint;
    assert.strictEqual(paint.state, "paint-only", `${where} first paint state`);
    assert.ok(paint.fcp_ms >= 1000, `${where} fcp_ms ${paint.fcp_ms}`);
    assert.ok(paint.cls > 0, `${where} cls ${paint.cls}`);
    assert.ok(fs.existsSync(path.join(run.line.run_dir, paint.shot)), `${where} first paint shot`);
  }
}

function verifyBusyCue(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const show = step(e, "s3");
    assert.strictEqual(show.busy_at_400, false, `${where} show total has no busy cue at 400 ms`);
    assert.strictEqual(show.effect.busy_at_400, false, `${where} the effect records the same cue`);
  }
}

const UX_KEYS = ["unsized_media", "unsnapped_carousels", "transparent_sticky", "deep_boxes", "label_proximity", "linear_motion"];

// ux-rules holds one violation of each DOM rule and a clean control beside it. ux-rules-clean holds only the clean twins.
function verifyUxFacts(run) {
  for (const e of entriesOf(run).filter((entry) => entry.name === "ux-rules")) {
    const where = `${e.size}-${e.theme}`;
    const ux = e.page.ux_facts;
    assert.ok(ux, `${where} ux_facts`);
    for (const key of UX_KEYS) assert.ok(Array.isArray(ux[key]), `${where} ${key} is a list`);
    const only = (key, selector) => assert.deepStrictEqual(ux[key].map((f) => f.selector), [selector], `${where} ${key} flags only ${selector}`);
    only("unsized_media", "#u-img");
    only("unsnapped_carousels", "#u-rail");
    assert.strictEqual(ux.unsnapped_carousels[0].snap, "none", `${where} rail has no snap`);
    assert.strictEqual(ux.unsnapped_carousels[0].peeks, true, `${where} rail peeks`);
    only("transparent_sticky", "#u-sticky");
    only("deep_boxes", "#u-deep-leaf");
    assert.strictEqual(ux.deep_boxes[0].depth, 3, `${where} deep box depth`);
    only("label_proximity", "#u-lp-label");
    assert.strictEqual(ux.label_proximity[0].for_id, "u-lp-b", `${where} label points at its field`);
    assert.ok(ux.label_proximity[0].gap_own_px > ux.label_proximity[0].gap_above_px, `${where} label gaps`);
    only("linear_motion", "#u-linear");
    assert.strictEqual(ux.linear_motion[0].kind, "transition", `${where} linear kind`);
    assert.strictEqual(ux.linear_motion[0].duration_ms, 200, `${where} linear duration`);
  }
}

function verifyUxClean(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    for (const key of UX_KEYS) assert.deepStrictEqual(e.page.ux_facts[key], [], `${where} clean ${key}`);
  }
}

function verifyUxRules(run) {
  verifyUxFacts(run);
  verifyLocatorControls(run);
  verifyChoices(run);
  verifyFirstPaint(run);
  verifyBusyCue(run);
}

// Run folders that hold only a handmade ledger.json, and a call to window-diff.js on two of them. No browser.
function handmadeRuns(prefix) {
  const { spawnSync } = require("child_process");
  const os = require("os");
  const script = path.join(__dirname, "..", "window-diff.js");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const write = (name, experiences) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "ledger.json"), JSON.stringify({ experiences }));
    return dir;
  };
  const run = (before, after) => {
    const result = spawnSync(process.execPath, [script, before, after], { encoding: "utf8" });
    assert.ok(result.status === 0 || result.status === 1, result.stderr || String(result.error));
    const rows = result.stdout.trim() ? result.stdout.trim().split("\n").map((line) => JSON.parse(line)) : [];
    return { status: result.status, rows };
  };
  return { root, write, run };
}

// Handmade ledgers, no browser. A swap and a long primary move are reported. Only a costlier walk exits 1.
function verifyMoveRows() {
  const { root, write, run } = handmadeRuns("wd-move-");
  const screen = (controls, clicks = 1) => ({ n: 1, window: "landing", text: "Hello", cost: { clicks, keys: 0, scroll_px: 0 }, controls });
  const walk = (steps, controls, clicks = 1) => ({ name: "home", size: "phone", theme: "light", steps, totals: { clicks, keys: 0, scroll_px: 0 }, windows: [screen(controls, clicks)] });
  const moved = (rows) => rows.filter((row) => row.changed === "control moved" || row.changed === "control left the screen");
  try {
    const home = { role: "link", name: "Home", x: 0, y: 0 };
    const inbox = { role: "link", name: "Inbox", x: 80, y: 0 };
    const swapped = write("swap-before", [walk([], [home, inbox])]);
    const swap = run(swapped, write("swap-after", [walk([], [{ ...inbox, x: 0 }, { ...home, x: 80 }])]));
    const swapRows = moved(swap.rows);
    assert.strictEqual(swap.rows[0].window, "whole walk", "the first row is still the whole walk");
    assert.ok(swap.rows.findIndex((row) => row.changed === "control moved") > 1, "move rows follow the cost rows");
    assert.deepStrictEqual(swapRows, [
      { walk: "home phone-light", window: "landing", control: "link Home", primary: false, changed: "control moved", px: 80, before: { order: 0, x: 0, y: 0 }, after: { order: 1, x: 80, y: 0 } },
      { walk: "home phone-light", window: "landing", control: "link Inbox", primary: false, changed: "control moved", px: 80, before: { order: 1, x: 80, y: 0 }, after: { order: 0, x: 0, y: 0 } },
    ]);

    const tap = [{ do: "click", on: { role: "button", name: "Get started" } }];
    const pushed = run(
      write("push-before", [walk(tap, [home, { role: "button", name: "Get started", x: 10, y: 20 }])]),
      write("push-after", [walk(tap, [home, { role: "button", name: "Get started", x: 410, y: 20 }])]),
    );
    assert.deepStrictEqual(moved(pushed.rows), [
      { walk: "home phone-light", window: "landing", control: "button Get started", primary: true, changed: "control moved", px: 400, before: { order: 1, x: 10, y: 20 }, after: { order: 1, x: 410, y: 20 } },
    ]);
    assert.strictEqual(pushed.status, 0, "a move alone does not exit 1");

    const same = run(swapped, swapped);
    assert.strictEqual(moved(same.rows).length, 0, "a self-diff emits no move rows");
    assert.ok(same.rows.every((row) => row.changed === "same cost"), "a self-diff stays on cost rows");

    const bare = ({ role, name }) => ({ role, name });
    const noXY = run(
      write("noxy-before", [walk([], [bare(home), bare(inbox)])]),
      write("noxy-after", [walk([], [bare(inbox), bare(home)])]),
    );
    assert.strictEqual(moved(noXY.rows).length, 0, "ledgers with no x or y emit no move rows");

    const inserted = run(
      write("insert-before", [walk([], [home])]),
      write("insert-after", [walk([], [{ role: "button", name: "New", x: 0, y: 0 }, home])]),
    );
    assert.strictEqual(moved(inserted.rows).length, 0, "a new control does not move the ones both windows hold");

    const slid = run(
      write("slide-before", [walk([], [{ role: "button", name: "Save", x: 0, y: 0 }])]),
      write("slide-after", [walk([], [{ role: "button", name: "Save", x: 400, y: 0 }])]),
    );
    assert.strictEqual(moved(slid.rows).length, 0, "distance counts for a tapped control");
    assert.strictEqual(slid.status, 0);

    const costly = run(
      write("cost-before", [walk([], [home], 1)]),
      write("cost-after", [walk([], [home], 2)]),
    );
    assert.strictEqual(costly.status, 1, "a costlier walk still exits 1");
    assert.strictEqual(moved(costly.rows).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// Taps and keys made after the last window opened belong to no window, so the whole-walk row counts the walk's own totals.
function verifyLastScreenTaps() {
  const { root, write, run } = handmadeRuns("wd-tail-");
  const walk = (totals) => ({
    name: "home", size: "phone", theme: "light", steps: [], totals: { scroll_px: 0, ...totals },
    windows: [{ n: 1, window: "landing", text: "Hello", cost: { clicks: 1, keys: 0, scroll_px: 0 }, controls: [] }],
  });
  try {
    const diff = run(write("tail-before", [walk({ clicks: 1, keys: 0 })]), write("tail-after", [walk({ clicks: 3, keys: 2 })]));
    const [whole] = diff.rows;
    assert.strictEqual(whole.window, "whole walk", "the first row is the whole walk");
    assert.strictEqual(whole.changed, "costlier", "two more taps and two keys on the last screen cost more");
    assert.deepStrictEqual([whole.before.taps_and_keys, whole.after.taps_and_keys], [1, 5], "the row holds the totals of the walk");
    assert.strictEqual(diff.rows.find((row) => row.window === "landing").changed, "same cost", "the window row still counts only the window");
    assert.strictEqual(diff.status, 1, "a costlier walk exits 1");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

// One [r, g, b] from an 8-bit RGB or RGBA PNG. Scanlines use filters None, Sub, Up, Average, and Paeth.
function pngPixel(file, x, y) {
  const buf = fs.readFileSync(file);
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error(`not a png: ${file}`);
  let offset = 8;
  let width = 0;
  let height = 0;
  let bpp = 0;
  const parts = [];
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > buf.length) throw new Error(`truncated png: ${file}`);
    if (type === "IHDR") {
      if (length < 13) throw new Error(`short IHDR: ${file}`);
      width = buf.readUInt32BE(start);
      height = buf.readUInt32BE(start + 4);
      const depth = buf[start + 8];
      const color = buf[start + 9];
      const interlace = buf[start + 12];
      if (depth !== 8 || (color !== 2 && color !== 6) || interlace !== 0) throw new Error(`unsupported png ${depth}/${color}/${interlace}`);
      bpp = color === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      parts.push(buf.subarray(start, end));
    } else if (type === "IEND") {
      break;
    }
    offset = end + 4;
  }
  if (!bpp || !parts.length) throw new Error(`png missing image data: ${file}`);
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const stride = width * bpp;
  const rows = Buffer.alloc(height * stride);
  let pos = 0;
  for (let row = 0; row < height; row++) {
    const filter = raw[pos];
    pos += 1;
    const at = row * stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? rows[at + i - bpp] : 0;
      const up = row > 0 ? rows[at - stride + i] : 0;
      const upLeft = row > 0 && i >= bpp ? rows[at - stride + i - bpp] : 0;
      const v = raw[pos];
      pos += 1;
      let value = v;
      if (filter === 1) value = v + left;
      else if (filter === 2) value = v + up;
      else if (filter === 3) value = v + ((left + up) >> 1);
      else if (filter === 4) value = v + paeth(left, up, upLeft);
      else if (filter !== 0) throw new Error(`png filter ${filter}`);
      rows[at + i] = value & 255;
    }
  }
  if (x < 0 || y < 0 || x >= width || y >= height) throw new Error(`pixel ${x},${y} outside ${width}x${height}`);
  const i = (y * width + x) * bpp;
  return [rows[i], rows[i + 1], rows[i + 2]];
}

function verifyFullShotHidden(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const seen = e.windows[0];
    assert.ok(seen, `${where} landing window`);
    assert.deepStrictEqual(seen.full_shot_hidden, ["#site-header"], `${where} full shot hides the outside header`);
    const pixel = pngPixel(path.join(run.line.run_dir, seen.shot), 2, 2);
    assert.deepStrictEqual(pixel, [180, 40, 20], `${where} header color ${pixel}`);
  }
}

function verifyLayoutShot(run) {
  verifyLayout(run);
  verifyFullShotHidden(run);
}

// group green: walked together, the run exits 0. group red: walked together, the run exits 1.
// No group: a run of its own, with the exit code given here.
const EXPECTATIONS = {
  "own-weight": { group: "green", verify: verifyOwnWeight },
  "empty-weight": { group: "green", verify: verifyEmptyWeight },
  "proposed-drift": { group: "green", verify: verifyProposedDrift },
  cases: { group: "green", verify: verifyCases },
  analytics: { group: "green", verify: verifyAnalytics },
  flags: { group: "green", verify: verifyFlags },
  reads: { group: "green", verify: verifyReads },
  only: { group: "green", verify: verifyOnly },
  "tab-widgets": { group: "green", verify: verifyTabWidgets },
  "tab-trap": { group: "green", verify: verifyTabTrap },
  controls: { group: "green", verify: verifyControls },
  layout: { group: "green", verify: verifyLayoutShot },
  settle: { group: "green", verify: verifySettle },
  autocomplete: { group: "green", verify: verifyAutocomplete },
  passes: { group: "green", verify: (run) => { PASSES.verifyPasses(run); BLUR.verifyBlur(run, pngPixel); } },
  "passes-clean": { group: "green", verify: (run) => { PASSES.verifyPassesClean(run); BLUR.verifyBlur(run, pngPixel); } },
  "ux-rules": { code: 0, verify: verifyUxRules },
  "ux-rules-clean": { code: 0, verify: verifyUxClean },
  drifted: { group: "red", verify: verifyDrifted },
  "over-baseline": { group: "red", verify: verifyOverBaseline },
  "bad-schema": { code: 2, verify: verifyBadSchema },
  submit: { code: 2, verify: verifySubmit },
  "submit-image": { code: 2, verify: verifySubmit },
  "submit-form-attr": { code: 2, verify: verifySubmit },
};

module.exports = { EXPECTATIONS, entriesOf, step, verifySweep, verifySweepTaps, verifySweepSkips, verifySweepOnePage, verifyNoSweep, verifyMoveRows, verifyLastScreenTaps };
