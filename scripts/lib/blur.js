// The blur pass: a blurred copy of the landing screenshot, and the loudest element on it. It writes page.blur.
// The first two functions run inside a page, so each stays self-contained, because a driver serializes it
// with toString(). The rest run in Node. The pass fails into its own field and never ends the walk.
const fs = require("fs");
const path = require("path");
const { attempt } = require("./passes");

// A squint is a blur wider than the type. 8 CSS pixels smears 16 px text into a bar and keeps a button.
const BLUR_CSS_PX = 8;

// Everything that paints on the first screen, with its box in CSS pixels. Called on the walk's own page,
// right after the landing screenshot, so the boxes match that picture. Read-only.
function paintCandidates(viewport) {
  const clip = (value, n) => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, n);
  const drawn = (el) => {
    try {
      return !!el.checkVisibility({ visibilityProperty: true });
    } catch {
      return false;
    }
  };
  const selectorOf = (el) => {
    if (el.id) return "#" + CSS.escape(el.id);
    const classes = [...(el.classList || [])].slice(0, 2).map((name) => "." + CSS.escape(name));
    return el.tagName.toLowerCase() + classes.join("");
  };
  const clear = (c) => c === "rgba(0, 0, 0, 0)" || c === "transparent";
  const textRect = (el) => {
    let box = null;
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !/\S/.test(node.textContent)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const q of range.getClientRects()) {
        if (q.width === 0 || q.height === 0) continue;
        box = box ? { left: Math.min(box.left, q.left), top: Math.min(box.top, q.top), right: Math.max(box.right, q.right), bottom: Math.max(box.bottom, q.bottom) } : { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
      }
    }
    return box;
  };
  const REPLACED = /^(img|video|canvas|svg|picture|iframe|input|select|textarea|button)$/;
  const found = [];
  let order = 0;
  for (const el of document.body.querySelectorAll("*")) {
    if (el.parentElement && el.parentElement.closest("svg")) continue;
    if (!drawn(el)) continue;
    const cs = getComputedStyle(el);
    const tag = el.tagName.toLowerCase();
    const boxed = REPLACED.test(tag) || !clear(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== "none");
    const own = textRect(el);
    if (!boxed && !own) continue;
    const r = boxed ? el.getBoundingClientRect() : own;
    const left = Math.max(0, r.left);
    const top = Math.max(0, r.top);
    const right = Math.min(viewport.width, r.right);
    const bottom = Math.min(viewport.height, r.bottom);
    if (right - left <= 0 || bottom - top <= 0 || (right - left) * (bottom - top) < 400) continue;
    const primaryCta = el.matches('[data-primary-cta], .bg-button-primary:not(:disabled):not([aria-disabled="true"]), [data-variant="primary"]:not(:disabled):not([aria-disabled="true"])');
    const interactive = primaryCta || el.matches('a[href], button:not(:disabled), input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [role=button]:not([aria-disabled="true"]), [role=link]:not([aria-disabled="true"])');
    found.push({ order: order++, tag, target: selectorOf(el), text: clip(el.innerText || el.value || el.getAttribute("alt") || el.getAttribute("aria-label"), 60), x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top), primaryCta, interactive });
  }
  return found
    .sort((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, 400)
    .sort((a, b) => a.order - b.order)
    .map(({ order, ...box }) => box);
}

// Runs on a blank page. Blurs the screenshot with a canvas filter, so no image library is needed, and
// finds the loudest candidate. A candidate is as loud as its area times how far its average color sits from
// the average color around it, as a contrast ratio minus 1. That average is what a squint leaves of it.
async function blurInPage({ png, scale, blurPx, candidates }) {
  const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const w = bitmap.width;
  const h = bitmap.height;

  const sigma = blurPx * scale;
  const m = Math.ceil(sigma * 3);
  const padded = document.createElement("canvas");
  padded.width = w + 2 * m;
  padded.height = h + 2 * m;
  const pc = padded.getContext("2d");
  pc.drawImage(bitmap, m, m);
  pc.drawImage(bitmap, 0, 0, 1, h, 0, m, m, h);
  pc.drawImage(bitmap, w - 1, 0, 1, h, w + m, m, m, h);
  pc.drawImage(bitmap, 0, 0, w, 1, m, 0, w, m);
  pc.drawImage(bitmap, 0, h - 1, w, 1, m, h + m, w, m);
  pc.drawImage(bitmap, 0, 0, 1, 1, 0, 0, m, m);
  pc.drawImage(bitmap, w - 1, 0, 1, 1, w + m, 0, m, m);
  pc.drawImage(bitmap, 0, h - 1, 1, 1, 0, h + m, m, m);
  pc.drawImage(bitmap, w - 1, h - 1, 1, 1, w + m, h + m, m, m);
  const blurred = document.createElement("canvas");
  blurred.width = w;
  blurred.height = h;
  const bc = blurred.getContext("2d");
  bc.filter = `blur(${sigma}px)`;
  bc.drawImage(padded, -m, -m);

  const sharp = document.createElement("canvas");
  sharp.width = w;
  sharp.height = h;
  const sc = sharp.getContext("2d", { willReadFrequently: true });
  sc.drawImage(bitmap, 0, 0);
  const data = sc.getImageData(0, 0, w, h).data;
  const stride = w + 1;
  const sums = [0, 1, 2].map(() => new Float64Array(stride * (h + 1)));
  for (let y = 0; y < h; y++) {
    const row = [0, 0, 0];
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        row[k] += data[i + k];
        sums[k][(y + 1) * stride + x + 1] = sums[k][y * stride + x + 1] + row[k];
      }
    }
  }
  const meanOf = (x0, y0, x1, y1) => {
    const n = (x1 - x0) * (y1 - y0);
    return sums.map((s) => (s[y1 * stride + x1] - s[y0 * stride + x1] - s[y1 * stride + x0] + s[y0 * stride + x0]) / n);
  };
  const totalOf = (x0, y0, x1, y1) => sums.map((s) => s[y1 * stride + x1] - s[y0 * stride + x1] - s[y1 * stride + x0] + s[y0 * stride + x0]);
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const clamp = (v, max) => Math.min(Math.max(Math.round(v), 0), max);

  let loudest = null;
  let bestPrimary = null;
  let bestSecondaryInteractive = null;
  let bestLoudBackdrop = null;
  const fullArea = w * h;
  for (const c of candidates) {
    const x0 = clamp(c.x * scale, w);
    const y0 = clamp(c.y * scale, h);
    const x1 = clamp((c.x + c.width) * scale, w);
    const y1 = clamp((c.y + c.height) * scale, h);
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    const pad = Math.max(8, Math.min(c.width, c.height) / 4) * scale;
    const ex0 = clamp(x0 - pad, w);
    const ey0 = clamp(y0 - pad, h);
    const ex1 = clamp(x1 + pad, w);
    const ey1 = clamp(y1 + pad, h);
    const inner = (x1 - x0) * (y1 - y0);
    const ringArea = (ex1 - ex0) * (ey1 - ey0) - inner;
    if (ringArea < inner * 0.05) continue;
    const inside = meanOf(x0, y0, x1, y1);
    const all = totalOf(ex0, ey0, ex1, ey1);
    const own = totalOf(x0, y0, x1, y1);
    const ring = all.map((v, k) => (v - own[k]) / ringArea);
    const hi = Math.max(lum(inside), lum(ring));
    const lo = Math.min(lum(inside), lum(ring));
    const contrast = (hi + 0.05) / (lo + 0.05);
    const score = c.width * c.height * (contrast - 1);
    if (score <= 0) continue;
    const item = {
      tag: c.tag,
      target: c.target,
      text: c.text,
      box: { x: c.x, y: c.y, width: c.width, height: c.height },
      contrast: Math.round(contrast * 100) / 100,
      score: Math.round(score),
    };
    const subtleContainerBackdrop = !c.interactive && inner > fullArea * 0.4 && contrast < 1.35;
    if (!subtleContainerBackdrop && (!loudest || score >= loudest.score)) loudest = item;
    if (c.primaryCta && (!bestPrimary || item.score >= bestPrimary.score)) bestPrimary = item;
    else if (c.interactive && !c.primaryCta && (!bestSecondaryInteractive || item.score >= bestSecondaryInteractive.score)) {
      bestSecondaryInteractive = item;
    } else if (!c.interactive && contrast >= 3 && (!bestLoudBackdrop || item.score >= bestLoudBackdrop.score)) {
      bestLoudBackdrop = item;
    }
  }
  let primary_cta = null;
  if (bestPrimary) {
    const dominant =
      bestPrimary.contrast >= 3 &&
      (!bestSecondaryInteractive || bestPrimary.score >= bestSecondaryInteractive.score) &&
      (!bestLoudBackdrop || bestPrimary.score * 2.5 >= bestLoudBackdrop.score);
    primary_cta = { ...bestPrimary, dominant };
  }
  return { png: blurred.toDataURL("image/png").split(",")[1], loudest, primary_cta };
}

// The candidates are read on the walk's own page while it still shows the landing screen.
function landingCandidates(page, size) {
  return attempt(() => page.evaluate(paintCandidates, { width: size.viewport.width, height: size.viewport.height }));
}

// Blurs the landing screenshot on a blank page and finds the loudest element on it. The blurred copy sits
// beside the screenshot as <shot>-blur.png. shot is relative to the run folder, as every other shot is.
async function blurFirstScreen({ browser, size, theme, runDir, shot, candidates }) {
  return attempt(async () => {
    if (!shot) throw new Error("the walk ended before its first screen");
    if (!Array.isArray(candidates)) throw new Error(candidates && candidates.error ? candidates.error : "no candidates were read from the first screen");
    const png = fs.readFileSync(path.join(runDir, shot)).toString("base64");
    const blank = await browser.newPage({ viewport: size.viewport, theme, block: null });
    try {
      const done = await blank.evaluate(blurInPage, { png, scale: size.viewport.scale, blurPx: BLUR_CSS_PX, candidates });
      const file = shot.replace(/\.png$/, "-blur.png");
      fs.writeFileSync(path.join(runDir, file), Buffer.from(done.png, "base64"));
      return { shot: file, blur_px: BLUR_CSS_PX, loudest: done.loudest, ...(done.primary_cta ? { primary_cta: done.primary_cta } : {}) };
    } finally {
      await blank.close().catch(() => {});
    }
  });
}

module.exports = { paintCandidates, blurInPage, landingCandidates, blurFirstScreen, BLUR_CSS_PX };
