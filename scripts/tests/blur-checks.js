// Checks for the blur pass. passes.html has a red band that outranks the button. passes-clean.html has no band,
// so the button is the loudest thing on it.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const entriesOf = (run) => run.ledger.experiences;
const SCALE = { phone: 2, desktop: 1 };

function verifyShotAndLoudest(run, e, where, loudestTarget) {
  const blur = e.page.blur;
  assert.strictEqual(blur.shot, `${e.name}/${where}/window-01-blur.png`, `${where} the blurred copy is named for the screenshot`);
  const file = path.join(run.line.run_dir, blur.shot);
  assert.ok(fs.existsSync(file) && fs.statSync(file).size > 0, `${where} blurred copy on disk`);
  assert.strictEqual(blur.blur_px, 8, `${where} blur width`);
  assert.strictEqual(blur.loudest.target, loudestTarget, `${where} the loudest element`);
  return file;
}

// At the top edge of the band a sharp pixel is solid red and the blurred one has mixed with the white above it.
// Deep inside the band both are the same red.
function verifyBand(run, e, where, blurred, pngPixel) {
  const box = e.page.blur.loudest.box;
  assert.deepStrictEqual([box.x, box.width, box.height], [0, e.viewport.width, 220], `${where} the band spans the screen`);
  const scale = SCALE[e.size];
  const x = 200 * scale;
  const edge = (box.y + 2) * scale;
  const inside = (box.y + box.height / 2) * scale;
  assert.deepStrictEqual(pngPixel(path.join(run.line.run_dir, e.windows[0].shot), x, edge), [200, 16, 46], `${where} sharp edge pixel`);
  assert.ok(pngPixel(blurred, x, edge)[1] > 60, `${where} the edge pixel is mixed with white, got ${pngPixel(blurred, x, edge)}`);
  const deep = pngPixel(blurred, x, inside);
  assert.ok(Math.abs(deep[0] - 200) < 6 && Math.abs(deep[1] - 16) < 6, `${where} the middle of the band keeps its color, got ${deep}`);
}

function verifyBlur(run, pngPixel) {
  for (const e of entriesOf(run)) {
    const where = `${e.size}-${e.theme}`;
    const blurred = verifyShotAndLoudest(run, e, where, e.name === "passes" ? "div.loud" : "#cta");
    if (e.name === "passes") verifyBand(run, e, where, blurred, pngPixel);
  }
}

module.exports = { verifyBlur };
