// What site-tokens.js reads from a live page, and how it shapes the result.
// tokensInPage runs in the page and must not touch anything outside its own body.
// Everything else runs in node.

const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"];
const ROLE_SELECTORS = {
  h1: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h4",
  h5: "h5",
  h6: "h6",
  p: "p",
  button: "button, [role=button], input[type=button], input[type=submit], input[type=reset]",
  input: "input:not([type=button], [type=submit], [type=reset], [type=checkbox], [type=radio], [type=hidden], [type=image], [type=file], [type=range], [type=color]), select, textarea",
  label: "label",
  small: "small",
};
const CELL_PX = 10;
const CAPS = { colors: 40, fills: 12, spacing: 15, styles: 5 };

// Runs in the page. Counts per element, so a colour inherited by a hundred children is not counted a hundred times:
// text colour counts only on elements that hold their own text or are form fields.
// The first-screen share samples the viewport on a CELL_PX grid with elementsFromPoint and composites the
// backgrounds it finds over white. A cell under an image, video, canvas, svg, iframe, or a url() background
// is unmeasured. A cell under a CSS gradient is counted by the solid colour beneath it and also in gradient_share.
// Elements with pointer-events none are invisible to elementsFromPoint.
// A cell that no element covers shows the page background: html's, or body's when html has none.
// With screens over 0, the same grid samples the whole page too, one screen at a time, up to that many screens.
// It scrolls the page to do so and puts it back at the top.
async function tokensInPage({ roles, cell, screens = 0 }) {
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });

  const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const memo = new Map();
  const rgba = (c) => {
    if (!memo.has(c)) {
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = "#000";
      cx.fillStyle = c;
      cx.fillRect(0, 0, 1, 1);
      const d = cx.getImageData(0, 0, 1, 1).data;
      memo.set(c, [d[0], d[1], d[2], d[3] / 255]);
    }
    return memo.get(c);
  };
  const h2 = (n) => n.toString(16).padStart(2, "0");
  const hex = (c) => `#${h2(c[0])}${h2(c[1])}${h2(c[2])}${c[3] < 1 ? h2(Math.round(c[3] * 255)) : ""}`;
  const over = (top, under) => [0, 1, 2].map((i) => Math.round(top[i] * top[3] + under[i] * (1 - top[3])));
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) && n !== 0 ? Math.round(n * 100) / 100 : null;
  };
  const tally = (map, v) => {
    const n = px(v);
    if (n !== null) add(map, n);
  };
  const SIDES = ["Top", "Right", "Bottom", "Left"];
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE"]);
  const isVisible = (el) => {
    if (SKIP.has(el.tagName) || el instanceof SVGElement || !el.checkVisibility({ visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const colors = new Map();
  const fonts = new Map();
  const radii = new Map();
  const spacing = { margin: new Map(), padding: new Map(), gap: new Map() };
  let elements = 0;
  for (const el of [document.documentElement, document.body, ...document.body.querySelectorAll("*")]) {
    if (!isVisible(el)) continue;
    elements += 1;
    const cs = getComputedStyle(el);
    const used = new Map();
    const use = (c, role) => {
      if (c[3] === 0) return;
      const key = hex(c);
      if (!used.has(key)) used.set(key, new Set());
      used.get(key).add(role);
    };
    const holdsText = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()) || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
    if (holdsText) {
      use(rgba(cs.color), "text");
      add(fonts, cs.fontFamily);
    }
    use(rgba(cs.backgroundColor), "background");
    for (const s of SIDES) {
      if (parseFloat(cs[`border${s}Width`]) > 0 && !["none", "hidden"].includes(cs[`border${s}Style`])) use(rgba(cs[`border${s}Color`]), "border");
    }
    for (const [key, set] of used) {
      if (!colors.has(key)) colors.set(key, { value: key, count: 0, text: 0, background: 0, border: 0 });
      const entry = colors.get(key);
      entry.count += 1;
      set.forEach((role) => (entry[role] += 1));
    }
    if (el !== document.documentElement && el !== document.body) add(radii, cs.borderTopLeftRadius);
    // The computed value of an auto margin stays "auto" here. getComputedStyle would give the used pixels.
    const map = el.computedStyleMap ? el.computedStyleMap() : null;
    for (const s of SIDES) {
      const auto = map && map.get(`margin-${s.toLowerCase()}`) instanceof CSSKeywordValue;
      if (!auto) tally(spacing.margin, cs[`margin${s}`]);
      tally(spacing.padding, cs[`padding${s}`]);
    }
    tally(spacing.gap, cs.rowGap);
    tally(spacing.gap, cs.columnGap);
  }

  const typography = {};
  for (const [role, selector] of Object.entries(roles)) {
    const styles = new Map();
    let count = 0;
    for (const el of document.querySelectorAll(selector)) {
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      count += 1;
      add(styles, JSON.stringify([cs.fontFamily, cs.fontSize, cs.fontWeight, cs.lineHeight, cs.letterSpacing]));
    }
    typography[role] = { count, styles: [...styles].map(([key, n]) => ({ style: JSON.parse(key), count: n })) };
  }

  // kind is "image" for a url() or image-set() background, "gradient" for a CSS gradient, and null for none.
  const bgOf = new Map();
  const layerOf = (el) => {
    if (!bgOf.has(el)) {
      const cs = getComputedStyle(el);
      const kind = cs.backgroundImage === "none" ? null : /url\(|image-set\(/.test(cs.backgroundImage) ? "image" : "gradient";
      bgOf.set(el, { kind, color: rgba(cs.backgroundColor) });
    }
    return bgOf.get(el);
  };
  // The page background paints the whole viewport. It is the html background, or the body background when html has none.
  const htmlLayer = layerOf(document.documentElement);
  const bodyOwnsCanvas = htmlLayer.color[3] === 0 && !htmlLayer.kind;
  const canvasLayer = bodyOwnsCanvas ? layerOf(document.body) : htmlLayer;
  // Samples the rows of the viewport from fromY down, at the current scroll position.
  const sample = (fromY) => {
    const fills = new Map();
    let cells = 0;
    let unmeasured = 0;
    let gradient = 0;
    for (let y = fromY + cell / 2; y < innerHeight; y += cell) {
      for (let x = cell / 2; x < innerWidth; x += cell) {
        cells += 1;
        const stack = [];
        let image = false;
        let shaded = false;
        let closed = false;
        const read = (layer) => {
          if (layer.kind === "image") image = true;
          else if (layer.kind === "gradient") shaded = true;
          if (image) return;
          if (layer.color[3] > 0) stack.push(layer.color);
          if (layer.color[3] === 1) closed = true;
        };
        for (const el of document.elementsFromPoint(x, y)) {
          if (el === document.documentElement || (el === document.body && bodyOwnsCanvas)) continue;
          if (el instanceof SVGElement || /^(IMG|VIDEO|CANVAS|PICTURE|IFRAME|OBJECT|EMBED)$/.test(el.tagName)) image = true;
          else read(layerOf(el));
          if (image || closed) break;
        }
        if (!image && !closed) read(canvasLayer);
        if (image) unmeasured += 1;
        else {
          if (shaded) gradient += 1;
          add(fills, hex([...stack.reduceRight((base, top) => over(top, base), [255, 255, 255]), 1]));
        }
      }
    }
    return { cells, unmeasured, gradient, fills: [...fills] };
  };
  const firstScreen = sample(0);
  // The whole page is sampled one screen at a time, top to bottom. The last screen counts only the rows below the one before it.
  let wholePage = null;
  if (screens > 0) {
    const sum = { screens: 0, cells: 0, unmeasured: 0, gradient: 0, fills: new Map() };
    const height = document.documentElement.scrollHeight;
    for (let top = 0; top < height && sum.screens < screens; top += innerHeight) {
      window.scrollTo({ top, left: 0, behavior: "instant" });
      const part = sample(top - scrollY);
      sum.screens += 1;
      sum.cells += part.cells;
      sum.unmeasured += part.unmeasured;
      sum.gradient += part.gradient;
      for (const [key, n] of part.fills) sum.fills.set(key, (sum.fills.get(key) || 0) + n);
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    wholePage = { ...sum, fills: [...sum.fills] };
  }

  const root = document.documentElement;
  const names = new Set();
  let unreadable = 0;
  const matchesRoot = (selector) =>
    selector.split(",").some((part) => {
      const s = part.trim();
      if (!s || s === "*") return false;
      try {
        return root.matches(s);
      } catch {
        return false;
      }
    });
  const readSheet = (sheet) => {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      unreadable += 1;
      return;
    }
    readRules(rules);
  };
  const readRules = (rules) => {
    for (const rule of rules) {
      if (rule.selectorText && matchesRoot(rule.selectorText)) {
        for (let i = 0; i < rule.style.length; i++) if (rule.style[i].startsWith("--")) names.add(rule.style[i]);
      }
      if (rule.styleSheet) readSheet(rule.styleSheet);
      if (rule.cssRules) readRules(rule.cssRules);
    }
  };
  [...document.styleSheets, ...document.adoptedStyleSheets].forEach(readSheet);
  for (let i = 0; i < root.style.length; i++) if (root.style[i].startsWith("--")) names.add(root.style[i]);
  const rootStyle = getComputedStyle(root);
  const variables = [...names].map((name) => [name, rootStyle.getPropertyValue(name).trim()]).filter(([, value]) => value !== "");

  return {
    title: document.title,
    viewport: { width: innerWidth, height: innerHeight },
    elements,
    colors: [...colors.values()],
    fonts: [...fonts],
    radii: [...radii],
    spacing: Object.fromEntries(Object.entries(spacing).map(([kind, map]) => [kind, [...map]])),
    typography,
    first_screen: firstScreen,
    whole_page: wholePage,
    root_variables: variables,
    unreadable_stylesheets: unreadable,
  };
}

const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const byCountThenKey = (a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value));

function topRole(entry) {
  return ["text", "background", "border"].reduce((best, role) => (entry[role] > entry[best] ? role : best), "text");
}

// The share of sampled cells each fill colour covers, largest first.
function shapeFills({ cells, unmeasured, gradient, fills }) {
  const ranked = fills.map(([value, n]) => ({ value, share: round(n / cells, 3) })).filter((f) => f.share > 0).sort((a, b) => b.share - a.share || a.value.localeCompare(b.value));
  return { cells, unmeasured_share: round(unmeasured / cells, 3), gradient_share: round(gradient / cells, 3), fills: ranked.slice(0, CAPS.fills) };
}

function shapeColors(raw) {
  const { cells, fills } = raw.first_screen;
  const share = new Map(fills.map(([value, n]) => [value, round(n / cells, 3)]));
  const colors = raw.colors
    .map((c) => ({ value: c.value, count: c.count, role: topRole(c), roles: { text: c.text, background: c.background, border: c.border }, first_screen_share: share.get(c.value) || 0 }))
    .sort(byCountThenKey)
    .slice(0, CAPS.colors);
  return { colors, first_screen: shapeFills(raw.first_screen) };
}

const toPx = (n) => `${n}px`;

function shapeSpacing(raw) {
  const rank = (pairs) => pairs.map(([px, count]) => ({ value: toPx(px), px, count })).sort((a, b) => b.count - a.count || a.px - b.px).slice(0, CAPS.spacing);
  const merged = new Map();
  for (const pairs of Object.values(raw)) for (const [px, count] of pairs) merged.set(px, (merged.get(px) || 0) + count);
  return { margin: rank(raw.margin), padding: rank(raw.padding), gap: rank(raw.gap), all: rank([...merged]) };
}

// One row per role, the most common style first. line_height_ratio is null when the line height is "normal".
function shapeTypography(raw) {
  const shaped = {};
  for (const [role, { count, styles }] of Object.entries(raw)) {
    const rows = styles
      .map(({ style: [fontFamily, fontSize, fontWeight, lineHeight, letterSpacing], count: n }) => {
        const lh = parseFloat(lineHeight);
        const size = parseFloat(fontSize);
        return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing, line_height_ratio: Number.isFinite(lh) && size > 0 ? round(lh / size, 3) : null, count: n };
      })
      .sort((a, b) => b.count - a.count || a.fontSize.localeCompare(b.fontSize))
      .slice(0, CAPS.styles);
    shaped[role] = { count, styles: rows };
  }
  return shaped;
}

// The ratio of each heading level's size to the next level present, larger over smaller. levels_apart is 2 or more when a level is missing.
function typeSteps(typography) {
  const present = HEADINGS.filter((h) => typography[h].styles.length).map((h) => ({ role: h, level: Number(h[1]), px: parseFloat(typography[h].styles[0].fontSize) }));
  return present.slice(1).map((next, i) => {
    const prev = present[i];
    return { from: prev.role, to: next.role, from_px: prev.px, to_px: next.px, ratio: next.px > 0 ? round(prev.px / next.px, 3) : null, levels_apart: next.level - prev.level };
  });
}

function shapeFonts(pairs) {
  const rows = new Map();
  for (const [stack, count] of pairs) {
    const family = stack.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const row = rows.get(family) || { family, stack, count: 0 };
    row.count += count;
    rows.set(family, row);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.family.localeCompare(b.family));
}

// radiusTags is the output of radii() in page-facts.js, the same record the runner keeps. Counts come from tokensInPage.
function shapeRadii(radiusTags, counts) {
  const seen = new Map(counts);
  return Object.entries(radiusTags)
    .map(([value, tags]) => ({ value, count: seen.get(value) || 0, tags }))
    .sort(byCountThenKey);
}

function shapePass(raw, radiusTags) {
  const typography = shapeTypography(raw.typography);
  return {
    title: raw.title,
    elements: raw.elements,
    ...shapeColors(raw),
    font_families: shapeFonts(raw.fonts),
    typography,
    type_steps: typeSteps(typography),
    rounded: shapeRadii(radiusTags, raw.radii),
    spacing: shapeSpacing(raw.spacing),
    root_variables: Object.fromEntries(raw.root_variables),
    unreadable_stylesheets: raw.unreadable_stylesheets,
  };
}

// The runner keeps the part of a pass a review compares: the heading steps, body text size, :root variables,
// and the fill shares of the first screen and of the whole page.
function shapeRunnerFacts(raw) {
  const typography = shapeTypography(raw.typography);
  const body = typography.p.styles[0];
  return {
    type_steps: typeSteps(typography),
    body_px: body ? parseFloat(body.fontSize) : null,
    root_variables: Object.fromEntries(raw.root_variables),
    first_screen: shapeFills(raw.first_screen),
    whole_page: raw.whole_page ? { screens: raw.whole_page.screens, ...shapeFills(raw.whole_page) } : null,
  };
}

module.exports = { ROLE_SELECTORS, CELL_PX, tokensInPage, shapePass, shapeRunnerFacts };
