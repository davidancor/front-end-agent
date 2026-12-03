// Checks for the zoom, forced colors, and reduced motion passes.
// passes.html holds one defect for each pass. passes-clean.html is the same page with every defect fixed.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { pagePasses, forcedPass } = require("../lib/passes");

const entriesOf = (run) => run.ledger.experiences;

function verifyZoom(e, where) {
  const phone = e.size === "phone";
  const [at200, at400] = e.page.zoom;
  assert.deepStrictEqual(e.page.zoom.map((z) => z.level), [200, 400], `${where} zoom levels`);
  assert.deepStrictEqual(e.page.zoom.map((z) => z.viewport_css.width), phone ? [320, 320] : [640, 320], `${where} CSS widths: a phone is held at the 320 px reflow width`);
  assert.deepStrictEqual(e.page.zoom.map((z) => z.floored), phone ? [true, true] : [false, false], `${where} floored`);
  assert.deepStrictEqual(e.page.zoom.map((z) => z.applied_percent), phone ? [117, 117] : [200, 400], `${where} the zoom that ran`);
  assert.strictEqual(at200.overflow_x_px > 0, phone, `${where} the 360 px row overflows 320 px and fits 640 px, got ${at200.overflow_x_px}`);
  assert.ok(at400.overflow_x_px >= 40, `${where} overflow at 400 percent is ${at400.overflow_x_px}`);
  assert.ok(at400.scroll_width > at400.client_width, `${where} scroll_width ${at400.scroll_width} over client_width ${at400.client_width}`);
  assert.deepStrictEqual(at400.cut_off.map((c) => c.target), ["#far"], `${where} the button past the page edge`);
  assert.strictEqual(at400.cut_off[0].how, "past the page edge", `${where} how it is cut`);
  assert.deepStrictEqual(at400.overlapped.map((o) => [o.a, o.b]), [["Left", "Right two"]], `${where} the two buttons that overlap`);
  assert.ok(at400.clipped_text.some((c) => c.target === "#clip" && c.how === "clipped by a container"), `${where} the sentence in the one-line box is clipped`);
  if (!phone) {
    assert.deepStrictEqual([at200.cut_off, at200.overlapped, at200.clipped_text], [[], [], []], `${where} nothing is wrong at 640 px`);
  }
}

function verifyForced(e, where) {
  const forced = e.page.forced_colors;
  assert.strictEqual(forced.emulated, true, `${where} forced colors turned on`);
  assert.deepStrictEqual(forced.vanished_controls.map((c) => [c.target, c.text]), [["#cta", "Get started"], ["#sw", "Email me receipts"]], `${where} the link and the role=switch span two screens down, each with a fill and no border`);
  assert.deepStrictEqual(forced.vanished_controls.map((c) => c.had), [["fill"], ["fill"]], `${where} what the link and the switch had`);
  assert.deepStrictEqual(forced.vanished_icons.map((i) => [i.target, i.kind]), [["span.icon", "mask"]], `${where} the mask icon`);
  assert.deepStrictEqual([forced.controls_checked, forced.icons_checked], [5, 1], `${where} what was checked`);
}

function verifyMotion(e, where) {
  const motion = e.page.reduced_motion;
  assert.strictEqual(motion.emulated, true, `${where} reduced motion turned on`);
  assert.strictEqual(motion.normal_running, 1, `${where} one animation runs without the preference`);
  assert.strictEqual(motion.running.count, 1, `${where} the loop still runs`);
  assert.deepStrictEqual([motion.running.items[0].target, motion.running.items[0].kind, motion.running.items[0].iterations], ["div.spinner", "css-animation", "infinite"], `${where} the running item`);
  assert.deepStrictEqual([motion.animation_set.count, motion.animation_set.rules[0].name, motion.animation_set.rules[0].duration_ms], [1, "spin", 1000], `${where} the animation still set`);
  assert.deepStrictEqual([motion.transition_set.rules[0].property, motion.transition_set.rules[0].duration_ms, motion.transition_set.rules[0].sample], ["transform", 200, "#cta"], `${where} the transition still set`);
}

// page.tokens: the heading steps, the :root variables, and the fill shares of the first screen and the whole page.
// The red band fills about a quarter of the first screen and less of the whole page, which runs three screens or more.
function verifyTokens(e, where) {
  const t = e.page.tokens;
  assert.deepStrictEqual(t.type_steps.map((s) => [s.from, s.to, s.from_px, s.to_px, s.ratio]), [["h1", "h2", 24, 22, 1.091], ["h2", "h3", 22, 20, 1.1]], `${where} heading steps`);
  assert.deepStrictEqual([t.body_px, t.root_variables], [16, { "--primary": "#00aa55" }], `${where} body size and :root variables`);
  const share = (part, value) => (part.fills.find((f) => f.value === value) || { share: 0 }).share;
  assert.deepStrictEqual(t.first_screen.fills.slice(0, 2).map((f) => f.value), ["#ffffff", "#c8102e"], `${where} first-screen fills`);
  assert.ok(share(t.first_screen, "#c8102e") > 0.2, `${where} the band on the first screen, got ${share(t.first_screen, "#c8102e")}`);
  assert.ok(t.whole_page.screens >= 3, `${where} whole page screens ${t.whole_page.screens}`);
  assert.ok(share(t.whole_page, "#c8102e") < share(t.first_screen, "#c8102e") / 2, `${where} the band takes less of the whole page, got ${share(t.whole_page, "#c8102e")}`);
}

function verifyPasses(run) {
  assert.strictEqual(entriesOf(run).length, 4, "four walks, two sizes by two themes");
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    verifyZoom(e, where);
    verifyForced(e, where);
    verifyMotion(e, where);
    verifyTokens(e, where);
  }
}

function verifyPassesClean(run) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    for (const z of e.page.zoom) {
      assert.strictEqual(z.overflow_x_px, 0, `${where} ${z.level} overflow`);
      assert.deepStrictEqual([z.cut_off, z.overlapped, z.clipped_text], [[], [], []], `${where} ${z.level} nothing cut, overlapped, or clipped`);
      assert.deepStrictEqual([z.checked.controls, z.checked.text > 0], [4, true], `${where} ${z.level} the same controls were looked at`);
    }
    const forced = e.page.forced_colors;
    assert.deepStrictEqual([forced.emulated, forced.vanished_controls, forced.vanished_icons], [true, [], []], `${where} nothing vanishes in forced colors`);
    assert.deepStrictEqual([forced.controls_checked, forced.icons_checked], [5, 1], `${where} the link, the switch, and the icon were looked at`);
    assert.deepStrictEqual([e.page.tokens.type_steps, e.page.tokens.root_variables], [[], {}], `${where} one heading level and no :root variables`);
    const motion = e.page.reduced_motion;
    assert.deepStrictEqual([motion.emulated, motion.normal_running, motion.running.count, motion.animation_set.count, motion.transition_set.count], [true, 1, 0, 0, 0], `${where} the loop runs only without the preference`);
  }
}

// Runs the two stub calls. The harness runs checks without awaiting them, so this runs first and the check reads the result.
async function collectRefusals() {
  const refusing = { evaluate: async () => ({}), forceColors: async () => { throw new Error("Invalid media"); } };
  const size = { name: "phone", viewport: { width: 375, height: 812, scale: 2, mobile: true } };
  const closed = { newPage: async () => { throw new Error("page would not open"); } };
  return {
    forced: await forcedPass(refusing),
    closed: await pagePasses({ browser: closed, url: "http://127.0.0.1:1/", size, theme: "dark", block: null }),
  };
}

// A driver that refuses forced colors is recorded as unsupported. A page that will not open fails each pass
// in its own field, and the call still returns, so the walk goes on.
function verifyRefusals({ forced, closed }) {
  assert.ok(forced.unsupported && forced.unsupported.includes("Invalid media"), `unsupported carries the reason: ${JSON.stringify(forced)}`);
  for (const key of ["zoom", "forced_colors", "reduced_motion"]) assert.ok(closed[key].error.includes("would not open"), `${key} keeps the message: ${JSON.stringify(closed[key])}`);
}

module.exports = { verifyPasses, verifyPassesClean, collectRefusals, verifyRefusals };
