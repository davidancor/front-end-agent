// Functions that run inside the page, ported from the field scripts (measure, keys, embed,
// chart-check) with every site selector removed. Each stays self-contained and read-only,
// because a driver serializes it with toString(). jumpLinks is the one exception. It scrolls and puts the page back.
const { inPage } = require("./driver/locator");

// A phone page wider than the viewport makes the browser zoom out and grow innerWidth,
// so overflow and page length are measured against the configured viewport instead.
function layoutFacts(viewport) {
  const de = document.documentElement;
  const colorOf = (el) => getComputedStyle(el).backgroundColor;
  const clear = (c) => c === "rgba(0, 0, 0, 0)" || c === "transparent";
  return {
    client_width: de.clientWidth,
    scroll_width: de.scrollWidth,
    overflow_x: Math.max(0, de.scrollWidth - viewport.width),
    page_screens: Math.round((de.scrollHeight / viewport.height) * 10) / 10,
    body_background: clear(colorOf(document.body)) ? colorOf(de) : colorOf(document.body),
  };
}

// Tight edges, fixed-height wrapping, lone tiles, uneven rows, orphan words, mixed button widths,
// tall bars, and unlabeled progress. Measured in the content block, on and off the screen.
function windowLayout() {
    const clip = (value) => (value || "").trim().replace(/\s+/g, " ").slice(0, 80);
    const textOf = (el) => clip(el.innerText || el.textContent);
  const out = {
    edge_tight: [],
    fixed_wrap: [],
    lone_tile: [],
    uneven_row: [],
    orphan_word: [],
    mixed_widths: [],
    tall_bar: [],
    unlabeled_progress: [],
  };
  try {
    if (!document.body) return out;

    const px = (value) => {
      const n = parseFloat(value);
      return Number.isFinite(n) ? n : 0;
    };
    const isFixedLength = (value) => {
      const v = (value || "").trim().toLowerCase();
      if (!v || v === "auto" || v === "unset" || v === "initial" || v === "inherit" || v === "none") return false;
      if (v.includes("%")) return false;
      if (/^(?:calc|min|max|clamp)\(/.test(v)) return true;
      if (/^[+-]?0+(?:\.0+)?$/.test(v)) return true;
      return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|ex|ch|cap|ic|lh|rlh|vw|vh|vi|vb|vmin|vmax|svmin|svmax|svw|svh|svi|svb|lvmin|lvmax|lvw|lvh|lvi|lvb|dvmin|dvmax|dvw|dvh|dvi|dvb|cm|mm|q|in|pt|pc|cqmin|cqmax|cqw|cqh|cqi|cqb)$/.test(v);
    };
    const drawnCache = new WeakMap();
    const drawn = (el) => {
      if (drawnCache.has(el)) return drawnCache.get(el);
      let ok = false;
      try {
        ok = !!el.checkVisibility({ visibilityProperty: true });
      } catch {
        ok = false;
      }
      drawnCache.set(el, ok);
      return ok;
    };
    const sized = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const viewOf = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    };
    const contentBlock = () => {
      const hit = document.elementFromPoint(Math.min(Math.max(innerWidth / 2, 0), innerWidth - 1), Math.min(Math.max(innerHeight / 2, 0), innerHeight - 1));
      const dialog = hit && hit.closest("[role=dialog], dialog[open]");
      if (dialog && drawn(dialog)) return dialog;
      const root = document.querySelector("main") || document.body;
      const heading = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].find((el) => drawn(el) && sized(el));
      if (!heading) return root;
      let node = heading.parentElement;
      while (node && node !== document.documentElement) {
        const controls = node.querySelectorAll("button, [role=button], input:not([type=hidden]), select, textarea, a");
        for (const control of controls) {
          if (control !== heading && drawn(control) && sized(control)) return node;
        }
        node = node.parentElement;
      }
      return root;
    };
    const hasBox = (el, cs) => {
      if (borderWidths(cs)) return true;
      if (cs.boxShadow && cs.boxShadow !== "none") return true;
      const parent = el.parentElement;
      const parentCs = parent ? getComputedStyle(parent) : null;
      const bg = cs.backgroundColor;
      const parentBg = parentCs ? parentCs.backgroundColor : "";
      if (bg !== parentBg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") return true;
      const image = cs.backgroundImage;
      return Boolean(image && image !== "none" && image !== (parentCs ? parentCs.backgroundImage : "none"));
    };
    const holdsText = (el) => /\S/.test(el.innerText || "");
    const countsForWidth = (el, cs) => hasBox(el, cs) && (el.getBoundingClientRect().width >= 24 || holdsText(el));
    const skipped = (el) => !!el.closest("script, style, noscript, svg");
    const matches = (el, selector) => {
      try {
        return el.matches(selector);
      } catch {
        return false;
      }
    };
    const borderWidths = (cs) => px(cs.borderTopWidth) >= 1 || px(cs.borderRightWidth) >= 1 || px(cs.borderBottomWidth) >= 1 || px(cs.borderLeftWidth) >= 1;
    const isCard = (el) => {
      const tag = el.tagName;
      if (tag === "ARTICLE" || tag === "SECTION" || tag === "FORM" || tag === "LI") return true;
      const cs = getComputedStyle(el);
      const bg = cs.backgroundColor;
      const boxed = px(cs.borderTopWidth) >= 1 && px(cs.borderRightWidth) >= 1 && px(cs.borderBottomWidth) >= 1 && px(cs.borderLeftWidth) >= 1;
      return boxed || (bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)");
    };
    const selectorOf = (el) => {
      if (el.id) return "#" + CSS.escape(el.id);
      const classes = [...(el.classList || [])].slice(0, 2).map((name) => "." + CSS.escape(name));
      return el.tagName.toLowerCase() + classes.join("");
    };
    const cluster = (items, topOf, limit) => {
      const groups = [];
      for (const item of items) {
        const top = topOf(item);
        let group = null;
        for (const existing of groups) {
          if (Math.max(existing.max, top) - Math.min(existing.min, top) <= limit) {
            group = existing;
            break;
          }
        }
        if (!group) {
          groups.push({ min: top, max: top, items: [item] });
          continue;
        }
        group.min = Math.min(group.min, top);
        group.max = Math.max(group.max, top);
        group.items.push(item);
      }
      return groups;
    };
    const linesOf = (el) => {
      const words = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || skipped(parent) || !drawn(parent)) continue;
        const text = node.textContent;
        const re = /\S+/g;
        let match;
        while ((match = re.exec(text))) {
          try {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            const rect = range.getClientRects()[0];
            if (!rect || rect.width === 0 || rect.height === 0) continue;
            words.push({ text: match[0], top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom });
          } catch {
            continue;
          }
        }
      }
      const lines = cluster(words, (word) => word.top, 3).map((group) => {
        let top = Infinity;
        let left = Infinity;
        let right = -Infinity;
        let bottom = -Infinity;
        for (const word of group.items) {
          top = Math.min(top, word.top);
          left = Math.min(left, word.left);
          right = Math.max(right, word.right);
          bottom = Math.max(bottom, word.bottom);
        }
        return { text: group.items.map((word) => word.text).join(" "), top, left, right, bottom };
      });
      lines.sort((a, b) => a.top - b.top);
      return lines;
    };
    const fixedSelectors = [];
    const walkRules = (rules) => {
      for (const rule of rules) {
        try {
          const media = typeof CSSMediaRule === "function" && rule instanceof CSSMediaRule;
          const supports = typeof CSSSupportsRule === "function" && rule instanceof CSSSupportsRule;
          if (media || supports) {
            walkRules(rule.cssRules);
            continue;
          }
          const height = rule.style && rule.style.getPropertyValue("height");
          if (height && rule.selectorText && isFixedLength(height)) fixedSelectors.push(rule.selectorText);
        } catch {
          continue;
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        walkRules(sheet.cssRules);
      } catch {
        continue;
      }
    }
    const heightFixed = (el) => {
      if (isFixedLength(el.style.getPropertyValue("height"))) return true;
      for (const selector of fixedSelectors) {
        try {
          if (el.matches(selector)) return true;
        } catch {
          continue;
        }
      }
      return false;
    };
    const cardOf = (el) => {
      for (let node = el.parentElement; node; node = node.parentElement) {
        if (node.tagName === "BODY" || node.tagName === "HTML") return null;
        if (isCard(node)) return node;
      }
      return null;
    };
    const buttons = [];
    const block = contentBlock();

    for (const el of block.querySelectorAll("*")) {
      if (skipped(el) || !drawn(el) || !sized(el)) continue;
      const cs = getComputedStyle(el);
      const blockLink = el.tagName === "A" && cs.display !== "inline";
      if ((matches(el, "button, [role=button]") || blockLink) && countsForWidth(el, cs)) buttons.push(el);

      const rowBox = cs.display === "grid" || (cs.display === "flex" && cs.flexWrap === "wrap");
      if (rowBox && (out.lone_tile.length < 10 || out.uneven_row.length < 10)) {
        const kids = [...el.children].filter((kid) => !skipped(kid) && drawn(kid) && sized(kid));
        const items = kids.map((kid) => ({ el: kid, rect: kid.getBoundingClientRect() }));
        const rows = cluster(items, (item) => item.rect.top, 4);
        if (out.lone_tile.length < 10 && rows.length >= 2) {
          let lowest = rows[0];
          let fullest = 0;
          for (const row of rows) {
            if (row.min >= lowest.min) lowest = row;
            if (row.items.length > fullest) fullest = row.items.length;
          }
          const lone = lowest.items.length === 1 ? lowest.items[0] : null;
          if (lone && lone.rect.width < el.clientWidth - 8 && fullest >= 2) {
            out.lone_tile.push({ text: textOf(lone.el), columns: fullest, in_view: viewOf(lone.el) });
          }
        }
        for (const row of rows) {
          if (out.uneven_row.length >= 10) break;
          if (row.items.length < 2) continue;
          let tall = -Infinity;
          let short = Infinity;
          for (const item of row.items) {
            if (item.rect.height > tall) tall = item.rect.height;
            if (item.rect.height < short) short = item.rect.height;
          }
          if (tall - short <= 8) continue;
          out.uneven_row.push({
            texts: row.items.map((item) => textOf(item.el)),
            heights: row.items.map((item) => Math.round(item.rect.height)),
            in_view: row.items.some((item) => viewOf(item.el)),
          });
        }
      }

      const edgeOn = out.edge_tight.length < 10;
      const fixedOn = out.fixed_wrap.length < 10;
      const orphanOn = out.orphan_word.length < 10;
      if (!edgeOn && !fixedOn && !orphanOn) continue;
      const tag = el.tagName;
      const control = matches(el, "button, input:not([type=hidden]), select, textarea, [role=button]");
      const edgeCandidate = control || blockLink || (tag !== "HTML" && tag !== "BODY" && tag !== "MAIN" && borderWidths(cs) && /\S/.test(el.textContent || ""));
      const orphanCandidate = matches(el, "h1, h2, h3, h4, h5, h6, button, [role=button]") || blockLink;
      const fixedCandidate = fixedOn && heightFixed(el);
      if (!(edgeOn && edgeCandidate) && !(orphanOn && orphanCandidate) && !fixedCandidate) continue;

      const lines = linesOf(el);
      if (edgeOn && edgeCandidate && lines.length) {
        const box = el.getBoundingClientRect();
        const innerLeft = box.left + px(cs.borderLeftWidth);
        const innerRight = box.right - px(cs.borderRightWidth);
        const innerTop = box.top + px(cs.borderTopWidth);
        const innerBottom = box.bottom - px(cs.borderBottomWidth);
        let gap = Infinity;
        for (const line of lines) gap = Math.min(gap, line.left - innerLeft, innerRight - line.right, line.top - innerTop, innerBottom - line.bottom);
        if (gap < 8 && countsForWidth(el, cs)) out.edge_tight.push({ selector: selectorOf(el), text: textOf(el), gap_px: Math.max(0, Math.round(gap)), in_view: viewOf(el) });
      }
      if (fixedCandidate && lines.length >= 2) {
        out.fixed_wrap.push({ text: textOf(el), height_px: Math.round(el.getBoundingClientRect().height), lines: lines.length, in_view: viewOf(el) });
      }
      if (orphanOn && orphanCandidate && lines.length >= 2) {
        const last = lines[lines.length - 1].text;
        if (!last.includes(" ") || /^\d+(?:\.\d+)?\s+[A-Za-z]+$/.test(last)) {
          out.orphan_word.push({ text: textOf(el), last_line: clip(last), in_view: viewOf(el) });
        }
      }
    }

    const byCard = new Map();
    for (const button of buttons) {
      const card = cardOf(button);
      if (!card) continue;
      if (!byCard.has(card)) byCard.set(card, []);
      byCard.get(card).push(button);
    }
    for (const group of byCard.values()) {
      if (out.mixed_widths.length >= 10) break;
      if (group.length < 2) continue;
      let wide = -Infinity;
      let narrow = Infinity;
      const widths = [];
      for (const button of group) {
        const width = button.getBoundingClientRect().width;
        widths.push(width);
        if (width > wide) wide = width;
        if (width < narrow) narrow = width;
      }
      if (wide - narrow <= 8) continue;
      out.mixed_widths.push({
        buttons: group.map((button, i) => ({ text: textOf(button), width_px: Math.round(widths[i]) })),
        in_view: group.some((button) => viewOf(button)),
      });
    }

    const textBlocks = (el) => {
      const blocks = [];
      const walk = (node) => {
        if (skipped(node) || !drawn(node)) return;
        const kids = [...node.children].filter((kid) => !skipped(kid) && drawn(kid) && linesOf(kid).length);
        if (kids.length) {
          kids.forEach(walk);
          return;
        }
        const lines = linesOf(node);
        if (lines.length) blocks.push({ text: textOf(node), lines: lines.length });
      };
      walk(el);
      return blocks;
    };
    const pinned = (el) => {
      const pos = getComputedStyle(el).position;
      if (pos === "fixed" || pos === "sticky") return true;
      for (let node = el.parentElement; node && node !== block.parentElement; node = node.parentElement) {
        const pcs = getComputedStyle(node);
        if (pcs.position !== "fixed" && pcs.position !== "sticky") continue;
        let scrolls = false;
        for (let mid = el.parentElement; mid && mid !== node; mid = mid.parentElement) {
          const oy = getComputedStyle(mid).overflowY;
          if (oy === "auto" || oy === "scroll" || oy === "overlay") scrolls = true;
        }
        return !scrolls;
      }
      return false;
    };
    const bars = [];
    for (const el of block.querySelectorAll("*")) {
      if (skipped(el) || !drawn(el) || !sized(el) || !pinned(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= innerWidth * 0.5 || rect.height > innerHeight * 0.45) continue;
      const blocks = textBlocks(el);
      if (rect.height <= innerHeight * 0.15 && !blocks.some((item) => item.lines >= 2)) continue;
      bars.push({ el, blocks });
    }
    for (const bar of bars) {
      if (out.tall_bar.length >= 10) break;
      if (bars.some((other) => other.el !== bar.el && other.el.contains(bar.el))) continue;
      const rect = bar.el.getBoundingClientRect();
      out.tall_bar.push({ height_px: Math.round(rect.height), in_view: viewOf(bar.el), blocks: bar.blocks });
    }

    const named = (el) => Boolean(el.getAttribute("aria-label") || el.getAttribute("aria-valuetext") || holdsText(el));
    for (const el of block.querySelectorAll("*")) {
      if (out.unlabeled_progress.length >= 10) break;
      if (skipped(el) || !drawn(el) || !sized(el) || named(el)) continue;
      if (el.parentElement && el.parentElement.closest("progress, [role=progressbar]")) continue;
      const rect = el.getBoundingClientRect();
      const progress = el.tagName === "PROGRESS" || el.getAttribute("role") === "progressbar";
      const hairline = rect.height < 8 && rect.width > innerWidth * 0.5;
      if (!progress && !hairline) continue;
      out.unlabeled_progress.push({ width_px: Math.round(rect.width), height_px: Math.round(rect.height), in_view: viewOf(el) });
    }

    const rect = block.getBoundingClientRect();
    out.box = {
      x: Math.round(Math.max(0, rect.left + scrollX)),
      y: Math.round(Math.max(0, rect.top + scrollY)),
      width: Math.round(Math.max(rect.width, 0)),
      height: Math.round(Math.max(rect.height, 0)),
    };
    return out;
  } catch {
    return out;
  }
}

// Text size and contrast share one walk over the visible text.
// Colors resolve through a canvas so oklch() and color-mix() come back as sRGB.
function textFacts() {
  const elements = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent.trim() || el.closest("script, style, noscript, svg")) continue;
    seen.add(el);
    if (el.checkVisibility({ visibilityProperty: true })) elements.push(el);
  }

  const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = "#000";
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const lum = ([r, g, b]) => {
    const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const over = (top, under) => [0, 1, 2].map((i) => Math.round(top[i] * top[3] + under[i] * (1 - top[3])));
  const gradientColor = (bgImage) => {
    if (!bgImage || bgImage === "none" || bgImage.includes("url(")) return null;
    const tokens = bgImage.match(/#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?|oklch|oklab|color-mix)\([^)]+\)/g);
    if (!tokens || !tokens.length) return null;
    const parsed = tokens.map(rgba).filter((c) => c[3] > 0);
    if (!parsed.length) return null;
    const avg = [0, 1, 2, 3].map((i) => parsed.reduce((sum, c) => sum + c[i], 0) / parsed.length);
    return [Math.round(avg[0]), Math.round(avg[1]), Math.round(avg[2]), avg[3]];
  };
  const isDarkDoc = document.documentElement.classList.contains("dark") ||
    getComputedStyle(document.documentElement).colorScheme === "dark";
  const rootBase = isDarkDoc ? [0, 0, 0] : [255, 255, 255];
  const backgroundOf = (el) => {
    const stack = [];
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      let c = rgba(cs.backgroundColor);
      if (c[3] === 0) {
        const grad = gradientColor(cs.backgroundImage);
        if (grad) c = grad;
      }
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 1) break;
    }
    return stack.reduceRight((base, layer) => over(layer, base), rootBase);
  };
  const clip = (el, n) => el.textContent.trim().replace(/\s+/g, " ").slice(0, n);

  const tiny = {};
  const low = [];
  for (const el of elements) {
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    if (size < 12) {
      const entry = (tiny[cs.fontSize] ||= { count: 0, samples: [] });
      entry.count += 1;
      if (entry.samples.length < 4) entry.samples.push(clip(el, 28));
    }
    if (low.length === 12) continue;
    const bg = backgroundOf(el);
    const fg = over(rgba(cs.color), bg);
    const large = size >= 24 || (size >= 18.66 && parseInt(cs.fontWeight) >= 700);
    const contrast = Math.round(ratio(fg, bg) * 100) / 100;
    if (contrast < (large ? 3 : 4.5)) low.push({ text: clip(el, 48), font_size: cs.fontSize, contrast, color: `rgb(${fg.join(",")})`, bg: `rgb(${bg.join(",")})` });
  }
  return { tiny_text: tiny, low_contrast: low };
}

function smallTaps(limit) {
  const out = [];
  for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=link]")) {
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || (r.width >= limit && r.height >= limit)) continue;
    if (getComputedStyle(el).display === "inline" && el.closest("p, li, figcaption, dd")) continue;
    out.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      text: (/^(input|select|textarea)$/i.test(el.tagName) ? el.getAttribute("aria-label") || "" : el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 34),
      width: Math.round(r.width * 10) / 10,
      height: Math.round(r.height * 10) / 10,
      y: Math.round(r.top + scrollY),
    });
    if (out.length === 20) break;
  }
  return out;
}

function radii() {
  const found = {};
  for (const el of document.querySelectorAll("body *")) {
    const radius = getComputedStyle(el).borderTopLeftRadius;
    if (radius && radius !== "0px") (found[radius] ||= new Set()).add(el.tagName.toLowerCase());
  }
  return Object.fromEntries(Object.entries(found).map(([k, tags]) => [k, [...tags].slice(0, 8)]));
}

// The header is the widest fixed or sticky bar that starts at the top of the viewport.
function headerFacts() {
  const de = document.documentElement;
  let bottom = 0;
  for (const el of document.body.querySelectorAll("*")) {
    const position = getComputedStyle(el).position;
    if (position !== "fixed" && position !== "sticky") continue;
    const r = el.getBoundingClientRect();
    if (r.top > 8 || r.height === 0 || r.width < de.clientWidth * 0.5 || r.height > innerHeight * 0.4) continue;
    if (el.checkVisibility({ visibilityProperty: true })) bottom = Math.max(bottom, Math.round(r.bottom));
  }
  const links = [...document.querySelectorAll("a[href]")].filter((a) => {
    const r = a.getBoundingClientRect();
    return a.checkVisibility({ visibilityProperty: true }) && r.bottom > 0 && r.top < innerHeight;
  });
  return { header_px: bottom, links_first_screen: links.length };
}

function frames() {
  return [...document.querySelectorAll("iframe")].map((f) => {
    const r = f.getBoundingClientRect();
    return { src: f.getAttribute("src") || "", width: Math.round(r.width), height: Math.round(r.height), title: f.getAttribute("title") };
  });
}

function charts() {
  const nameOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    const labelled = by ? by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ") : "";
    const text = labelled || el.getAttribute("aria-label") || el.querySelector(":scope > title")?.textContent || el.closest("figure")?.querySelector("figcaption")?.textContent || "";
    return text.replace(/\s+/g, " ").trim();
  };
  const out = [];
  for (const el of document.querySelectorAll("svg, canvas")) {
    if (el.parentElement?.closest("svg") || !el.checkVisibility({ visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    const canvas = el.tagName.toLowerCase() === "canvas";
    const marks = canvas ? 0 : el.querySelectorAll("path, rect, circle, line, polyline, polygon").length;
    const chartLike = canvas ? r.width >= 150 && r.height >= 80 : r.width >= 200 && r.height >= 100 && marks >= 5;
    if (!chartLike) continue;
    const name = nameOf(el);
    out.push({ kind: canvas ? "canvas" : "svg", width: Math.round(r.width), height: Math.round(r.height), role: el.getAttribute("role"), has_name: name !== "", name: name.slice(0, 80) || null });
    if (out.length === 10) break;
  }
  return out;
}

function mainHtml() {
  const copy = (document.querySelector("main, [role=main]") || document.body).cloneNode(true);
  copy.querySelectorAll("script, style, noscript, svg, template, iframe").forEach((n) => n.remove());
  return copy.outerHTML;
}

// Called after each Tab press. Looks through shadow roots and same-origin frames, so a widget
// is many stops and not one. Returns null once focus leaves the page. relation says how the stop
// compares with earlier ones: new, same as the last, first stop again, or an earlier stop.
function describeFocus(headerPx) {
  let el = document.activeElement;
  if (!el || el === document.body || el === document.documentElement) return null;
  let frameTop = 0;
  for (;;) {
    const inShadow = el.shadowRoot && el.shadowRoot.activeElement;
    if (inShadow) {
      el = inShadow;
      continue;
    }
    if (el.tagName === "IFRAME") {
      let doc = null;
      try { doc = el.contentDocument; } catch {}
      if (doc) {
        const inFrame = doc.activeElement;
        if (!inFrame || inFrame === doc.body || inFrame === doc.documentElement) return null;
        frameTop += el.getBoundingClientRect().top;
        el = inFrame;
        continue;
      }
    }
    break;
  }
  const state = (window.__feTab ||= { seen: new WeakSet(), first: null, last: null });
  const relation = el === state.last ? "same" : el === state.first ? "first" : state.seen.has(el) ? "seen" : "new";
  state.seen.add(el);
  state.first ||= el;
  state.last = el;
  const view = el.ownerDocument.defaultView;
  const r = el.getBoundingClientRect();
  const cs = view.getComputedStyle(el);
  const top = r.top + frameTop;
  const parentOf = (n) => n.parentElement || n.getRootNode().host || (n.ownerDocument.defaultView && n.ownerDocument.defaultView.frameElement) || null;
  let inBar = false;
  for (let n = el; n; n = parentOf(n)) {
    const position = n.ownerDocument.defaultView.getComputedStyle(n).position;
    if (position === "fixed" || position === "sticky") inBar = true;
  }
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id || null,
    role: el.getAttribute("role"),
    text: (el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 30),
    y: Math.round(top + scrollY),
    top: Math.round(top),
    height: Math.round(r.height),
    ring: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none",
    hidden_under_header: headerPx > 0 && !inBar && top < headerPx && top + r.height > 0,
    relation,
    in_frame: el.tagName === "IFRAME" || el.ownerDocument !== document,
  };
}

// The controls a visitor could reach with Tab, counted without pressing anything.
function focusableCount() {
  const selector = "a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=''], [contenteditable='true']";
  return [...document.querySelectorAll(selector)].filter((el) => {
    if (el.disabled || el.getAttribute("tabindex") === "-1" || el.closest("[inert]")) return false;
    return el.checkVisibility({ visibilityProperty: true });
  }).length;
}

const controlLabels = inPage((view) => view.controls().map(({ name, role }) => ({ name, role })));

// Where each in-page link lands, measured with the browser's own jump. The page goes back to where it was.
// A link whose target does not exist is left out. A target the page does not draw has no position.
const jumpLinks = inPage(function (view, viewport) {
  const idOf = (a) => {
    const raw = a.getAttribute("href").slice(1);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  };
  const targetOf = (a) => {
    const id = idOf(a);
    return id && (document.getElementById(id) || document.querySelector(`a[name="${CSS.escape(id)}"]`));
  };
  const inView = (el) => {
    const r = el.getBoundingClientRect();
    return r.top >= 0 && r.left >= 0 && r.bottom <= viewport.height && r.right <= viewport.width;
  };
  const measure = (target) => {
    if (!view.sized(target)) return { target_top_px: null, first_input_in_view: null };
    target.scrollIntoView({ block: "start", behavior: "instant" });
    const input = [...target.querySelectorAll("input:not([type=hidden]), select, textarea")].find(view.sized);
    return { target_top_px: Math.round(target.getBoundingClientRect().top), first_input_in_view: input ? inView(input) : null };
  };
  const x = scrollX;
  const y = scrollY;
  const rows = [];
  for (const a of document.querySelectorAll('a[href^="#"]')) {
    const target = targetOf(a);
    if (target) rows.push({ name: view.nameOf(a, view.roleOf(a)), href: a.getAttribute("href"), ...measure(target) });
  }
  scrollTo({ left: x, top: y, behavior: "instant" });
  return rows;
});

// Choices on the page: radios, checks, switches, tabs, selects, and cards a class marks as chosen.
const choices = inPage(function (view, selector) {
  const root = selector ? document.querySelector(selector) : document;
  if (!root) return { items: [], marked: [], groups: [], focused: "" };
  const PICKABLE = 'input[type=checkbox], input[type=radio], select, [role=checkbox], [role=radio], [role=switch], [role=tab], [aria-pressed]';
  const MONEY = /[$€£¥]\s?\d[\d.,]*/;
  const kindOf = (el) => (el.tagName === "SELECT" ? "select" : el.hasAttribute("aria-pressed") ? "pressed" : view.roleOf(el));
  const priceNear = (el) => {
    if (el.tagName === "SELECT") {
      const picked = el.options[el.selectedIndex];
      const own = picked && view.norm(picked.text).match(MONEY);
      if (own) return own[0];
    }
    let box = el.closest("label") || el.parentElement;
    for (let i = 0; i < 3 && box; i++, box = box.parentElement) {
      if (box.querySelectorAll(PICKABLE).length > 1) break;
      const hit = view.norm(box.innerText).match(MONEY);
      if (hit) return hit[0];
    }
    return null;
  };
  const groupOf = (el) => {
    const set = el.closest("fieldset, [role=radiogroup], [role=tablist]");
    return set ? view.nameOf(set, view.roleOf(set)) || set.getAttribute("role") : el.name || null;
  };
  const items = [];
  const selects = [];
  for (const el of root.querySelectorAll(PICKABLE)) {
    const select = el.tagName === "SELECT";
    const picked = select ? el.options[el.selectedIndex] : null;
    items.push({
      kind: kindOf(el),
      name: view.nameOf(el, view.roleOf(el)),
      group: groupOf(el),
      checked: select ? null : view.stateOf(el),
      value: picked ? view.norm(picked.text) : null,
      placeholder: select ? !picked || picked.value === "" || picked.disabled : null,
      price: priceNear(el),
      visible: view.exposed(el) && view.sized(el),
    });
    if (select) selects.push(el);
    if (items.length === 60) break;
  }
  const SIGNAL = /^(selected|active|current|checked|popular|recommended|featured|best|highlighted|preferred)$/i;
  const marked = [];
  const hits = [];
  for (const el of root.querySelectorAll("[class]")) {
    const signal = [...el.classList].flatMap((c) => c.split(/[^a-z0-9]+/i)).find((t) => SIGNAL.test(t));
    if (!signal || hits.some((h) => h.contains(el)) || !view.exposed(el) || !view.sized(el)) continue;
    const text = view.norm(el.innerText);
    const price = (text.match(MONEY) || [null])[0];
    if (text.length > 400 || !(price || el.matches("button, [role=tab], [role=radio], label"))) continue;
    hits.push(el);
    marked.push({ name: view.norm((el.querySelector("h1, h2, h3, h4, b, strong") || el).innerText).slice(0, 40), price, signal: `class:${signal}` });
    if (marked.length === 8) break;
  }
  const groups = new Map();
  for (const it of items) {
    if (it.kind !== "radio" && it.kind !== "tab") continue;
    const g = groups.get(`${it.kind}|${it.group}`) || { kind: it.kind, name: it.group, options: 0, selected: [] };
    g.options += 1;
    if (it.checked) g.selected.push(it.name);
    groups.set(`${it.kind}|${it.group}`, g);
  }
  // A select group counts option elements. The select itself is not one option.
  for (let i = 0; i < selects.length; i++) {
    const el = selects[i];
    const picked = el.options[el.selectedIndex];
    const placeholder = !picked || picked.value === "" || picked.disabled;
    groups.set(`select|${i}`, {
      kind: "select",
      name: view.nameOf(el, view.roleOf(el)),
      options: el.querySelectorAll("option").length,
      selected: picked && !placeholder ? [view.norm(picked.text)] : [],
    });
  }
  const active = document.activeElement;
  const idle = !active || active === document.body || active === document.documentElement;
  return { focused: idle ? "" : view.describe(active), items, marked, groups: [...groups.values()].map((g) => ({ ...g, none_selected: g.selected.length === 0 })) };
});

// How far a control looks like an ad. Called with no element, it scans the page. Called on one, it describes that one.
const adLook = inPage(function (view, only) {
  const IAB = [[300, 250], [728, 90], [320, 50], [160, 600], [300, 600], [970, 250]];
  const AD_WORD = /^(ads?|advert|advertisement|banner|promo|sponsor|sponsored|adsense)$/i;
  const tokens = (el) => [...el.classList, ...(el.id ? [el.id] : [])].flatMap((t) => t.split(/[^a-z0-9]+/i)).filter(Boolean);
  const lookOf = (el) => {
    const picture = el.matches("img, input[type=image]") ? el : el.querySelector("img, picture, canvas, video");
    const imageOnly = !view.norm(el.innerText) && Boolean(picture || /url\(/.test(getComputedStyle(el).backgroundImage));
    const r = (imageOnly && picture ? picture : el).getBoundingClientRect();
    const size = `${Math.round(r.width)}x${Math.round(r.height)}`;
    const iab = IAB.find(([w, h]) => Math.abs(r.width - w) <= 6 && Math.abs(r.height - h) <= 6);
    const words = [];
    for (let n = el, i = 0; n && n !== document.body && i < 3; n = n.parentElement, i++) words.push(...tokens(n).filter((t) => AD_WORD.test(t)));
    const flags = [];
    if (imageOnly) flags.push("image-only");
    if (iab) flags.push("iab-size");
    if (words.length) flags.push("ad-word");
    if (el.getAnimations({ subtree: true }).some((a) => a.effect && a.effect.getComputedTiming().iterations === Infinity)) flags.push("looping-animation");
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (el.tagName !== "IFRAME" && top && top.tagName === "IFRAME") flags.push("iframe-on-top");
    return { flags, size, words: [...new Set(words)] };
  };
  if (only) return lookOf(only);
  const out = [];
  for (const el of document.querySelectorAll("a[href], button, [role=button], [role=link], input[type=submit], input[type=button], input[type=image], iframe")) {
    if (!view.exposed(el) || !view.sized(el)) continue;
    const look = lookOf(el);
    const role = view.roleOf(el) || el.tagName.toLowerCase();
    if (look.flags.length) out.push({ role, name: el.tagName === "IFRAME" ? view.norm(el.title) : view.nameOf(el, role), ...look });
    if (out.length === 30) break;
  }
  return out;
});

async function runAxe() {
  const out = await window.axe.run(document, { resultTypes: ["violations"] });
  return out.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length }));
}

// First paint and contentful paint as of this moment. Read during navigation, before load.
function paintProbe() {
  const at = (name) => {
    const entry = performance.getEntriesByName(name)[0];
    return entry ? Math.round(entry.startTime) : null;
  };
  return { url: location.href, fp_ms: at("first-paint"), fcp_ms: at("first-contentful-paint") };
}

// Paint timings and layout shift, including entries that happened before this read.
function paintFacts() {
  const watch = (type) => {
    const observer = new PerformanceObserver(() => {});
    observer.observe({ type, buffered: true });
    const rows = observer.takeRecords();
    observer.disconnect();
    return rows;
  };
  const shifted = watch("layout-shift").filter((entry) => !entry.hadRecentInput);
  const lcp = watch("largest-contentful-paint").at(-1);
  const paint = Object.fromEntries(performance.getEntriesByType("paint").map((entry) => [entry.name, Math.round(entry.startTime)]));
  return {
    fp_ms: paint["first-paint"] ?? null,
    fcp_ms: paint["first-contentful-paint"] ?? null,
    lcp_ms: lcp ? Math.round(lcp.startTime) : null,
    cls: Math.round(shifted.reduce((sum, entry) => sum + entry.value, 0) * 1000) / 1000,
    shifts: shifted.length,
  };
}

// Six rules a page can break that a stylesheet read can show: media with no reserved space, carousels with no snap,
// see-through sticky bars, boxes nested three deep, labels nearer the field above, and linear easing on controls.
function uxFacts() {
  const out = { unsized_media: [], unsnapped_carousels: [], transparent_sticky: [], deep_boxes: [], label_proximity: [], linear_motion: [] };
  try {
    if (!document.body) return out;
    const CAP = 20;
    const drawn = (el) => {
      try {
        return !!el.checkVisibility({ visibilityProperty: true });
      } catch {
        return false;
      }
    };
    const clear = (c) => !c || c === "rgba(0, 0, 0, 0)" || c === "transparent";
    const selectorOf = (el) => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const parts = [];
      let node = el;
      while (node && node.nodeType === 1 && node !== document.body && parts.length < 4) {
        let part = node.localName;
        if (node.id) {
          parts.unshift(`#${CSS.escape(node.id)}`);
          break;
        }
        const cls = typeof node.className === "string" ? node.className.trim().split(/\s+/).filter(Boolean)[0] : "";
        if (cls) part += `.${CSS.escape(cls)}`;
        const same = node.parentElement ? [...node.parentElement.children].filter((c) => c.localName === node.localName) : [];
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
        parts.unshift(part);
        node = node.parentElement;
      }
      return parts.join(" > ");
    };
    const push = (key, item) => {
      if (out[key].length < CAP) out[key].push(item);
    };
    const all = [...document.body.querySelectorAll("*")].filter(drawn);

    for (const el of all) {
      const tag = el.localName;
      const cs = getComputedStyle(el);

      if (tag === "img" || tag === "video" || tag === "iframe") {
        const attrs = el.hasAttribute("width") && el.hasAttribute("height");
        const map = el.computedStyleMap ? el.computedStyleMap() : null;
        const height = map ? String(map.get("height")) : "auto";
        const minHeight = map ? String(map.get("min-height")) : "auto";
        const reserved = attrs || cs.aspectRatio !== "auto" || height !== "auto" || (minHeight !== "auto" && minHeight !== "0px");
        if (!reserved) push("unsized_media", { selector: selectorOf(el), tag });
      }

      if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 24) {
        const kids = [...el.children].filter(drawn);
        if (kids.length >= 2) {
          const box = el.getBoundingClientRect();
          const peeks = kids.some((k) => {
            const r = k.getBoundingClientRect();
            return r.left < box.right - 8 && r.right > box.right + 8;
          });
          const snap = cs.scrollSnapType || "none";
          if (snap === "none") push("unsnapped_carousels", { selector: selectorOf(el), snap, peeks, children: kids.length });
        }
      }

      if (cs.position === "sticky" && clear(cs.backgroundColor) && cs.backgroundImage === "none" && (!cs.backdropFilter || cs.backdropFilter === "none")) {
        push("transparent_sticky", { selector: selectorOf(el), top: cs.top });
      }

      if (el.matches("a, button, [role=button], [role=switch], [role=menuitem], [role=tab], [role=dialog], summary")) {
        const skip = el.matches("[role=progressbar], progress, [aria-busy=true]") || /spin|shimmer|marquee|progress|loader/i.test(`${el.id} ${typeof el.className === "string" ? el.className : ""}`);
        if (!skip) {
          const list = (value) => (value || "").split(/,(?![^(]*\))/).map((v) => v.trim());
          const secs = (v) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000) || 0;
          const check = (kind, durations, timings, names) => {
            const d = list(durations);
            const t = list(timings);
            const n = names ? list(names) : null;
            for (let i = 0; i < d.length; i++) {
              const ms = secs(d[i]);
              if (ms > 0 && t[i % t.length] === "linear" && (!n || n[i % n.length] !== "none")) return { selector: selectorOf(el), duration_ms: Math.round(ms), kind };
            }
            return null;
          };
          const hit = check("transition", cs.transitionDuration, cs.transitionTimingFunction, null) || check("animation", cs.animationDuration, cs.animationTimingFunction, cs.animationName);
          if (hit) push("linear_motion", hit);
        }
      }
    }

    const boxed = (el, cs) => {
      const sides = ["Top", "Right", "Bottom", "Left"];
      if (sides.every((s) => parseFloat(cs[`border${s}Width`]) >= 1 && cs[`border${s}Style`] !== "none")) return true;
      if (cs.boxShadow && cs.boxShadow !== "none") return true;
      if (clear(cs.backgroundColor)) return false;
      const parent = el.parentElement;
      return !parent || getComputedStyle(parent).backgroundColor !== cs.backgroundColor;
    };
    const boxCache = new WeakMap();
    const isBox = (el) => {
      if (!boxCache.has(el)) boxCache.set(el, boxed(el, getComputedStyle(el)));
      return boxCache.get(el);
    };
    for (const el of all) {
      if (!el.matches("div, section, article, aside, fieldset, li") || !isBox(el)) continue;
      let depth = 1;
      for (let node = el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        if (isBox(node)) depth++;
      }
      if (depth === 3) push("deep_boxes", { selector: selectorOf(el), depth });
    }

    const controls = all.filter((el) => el.matches("input:not([type=hidden]), select, textarea, button"));
    for (const label of all) {
      if (label.localName !== "label" || !label.htmlFor) continue;
      const target = document.getElementById(label.htmlFor);
      if (!target || !drawn(target)) continue;
      const lr = label.getBoundingClientRect();
      const tr = target.getBoundingClientRect();
      if (tr.top < lr.bottom - 1) continue;
      const scope = label.closest("form, fieldset, section, main") || document.body;
      const before = controls.filter((c) => c !== target && scope.contains(c) && !label.contains(c) && label.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_PRECEDING);
      const prev = before[before.length - 1];
      if (!prev) continue;
      const above = Math.round(lr.top - prev.getBoundingClientRect().bottom);
      const own = Math.round(tr.top - lr.bottom);
      if (above >= 0 && own > above + 2) push("label_proximity", { selector: selectorOf(label), for_id: label.htmlFor, gap_own_px: own, gap_above_px: above });
    }
  } catch {
    return { unsized_media: [], unsnapped_carousels: [], transparent_sticky: [], deep_boxes: [], label_proximity: [], linear_motion: [] };
  }
  return out;
}

function ergonomicsFacts(opts) {
  const enforceTouch44 = Boolean(opts && opts.enforceTouch44);
  const minTapPx = enforceTouch44 ? 44 : 24;
  const minGapPx = Number.isFinite(opts && opts.minGapPx) ? opts.minGapPx : 8;
  const out = {
    dead_controls: [],
    undersized_taps: [],
    crowded_taps: [],
    leaked_tokens: [],
    cognitive_clutter: [],
  };
  try {
    if (!document.body) return out;
    const clip = (s, n = 48) => String(s || "").trim().replace(/\s+/g, " ").slice(0, n);
    const drawn = (el) => {
      try {
        return !!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('[aria-hidden="true"], [inert]');
      } catch {
        return false;
      }
    };
    const disabledOf = (el) => Boolean(el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest("fieldset:disabled"));
    const labelOf = (el) => clip(
      /^(input|select|textarea)$/i.test(el.tagName)
        ? el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.name || el.id
        : el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || el.id,
    );
    const hasReactActionHandler = (el) => {
      const HANDLERS = ["onClick", "onPress", "onPointerDown", "onMouseDown", "onKeyDown", "onChange", "onSelect"];
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        const key = Object.keys(node).find((k) => k.startsWith("__reactProps$"));
        if (key && node[key] && HANDLERS.some((h) => typeof node[key][h] === "function")) return true;
        if (node !== el && node.matches("main, section, article, form, nav, header, footer")) break;
      }
      return false;
    };
    const isReactMounted = (el) => Object.keys(el).some((k) => k.startsWith("__reactProps$") || k.startsWith("__reactFiber$"));

    // 1. Dead controls (inert links and unbound buttons)
    const interactiveCandidates = [...document.querySelectorAll(
      "a, button, summary, input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=switch], [role=tab]",
    )].filter((el) => drawn(el) && !disabledOf(el));

    for (const el of interactiveCandidates) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const tag = el.tagName.toLowerCase();
      const role = (el.getAttribute("role") || "").trim().split(/\s+/)[0];
      const hasInlineClick = typeof el.onclick === "function" || Boolean(el.getAttribute("onclick"));

      if (tag === "a" || role === "link") {
        const rawHref = el.getAttribute("href");
        const deadHref =
          rawHref === null ||
          rawHref.trim() === "" ||
          rawHref.trim() === "#" ||
          /^javascript:\s*(?:void\s*\(\s*0\s*\)|0|;)?\s*$/i.test(rawHref.trim());
        if (deadHref && !hasInlineClick && !hasReactActionHandler(el)) {
          if (out.dead_controls.length < 20) {
            out.dead_controls.push({ tag, id: el.id || null, text: labelOf(el), reason: rawHref === null ? "missing-href" : "inert-href" });
          }
        }
      } else if (tag === "button" || role === "button") {
        if (el.hasAttribute("data-dead-control")) {
          if (out.dead_controls.length < 20) {
            out.dead_controls.push({ tag, id: el.id || null, text: labelOf(el), reason: "marked-dead-control" });
          }
          continue;
        }
        if (tag === "summary" || el.closest("summary, label")) continue;
        const typeAttr = (el.getAttribute("type") || (tag === "button" ? "submit" : "")).toLowerCase();
        const submitsForm = (typeAttr === "submit" || typeAttr === "reset") && Boolean(el.form || el.closest("form"));
        const declarativeTrigger =
          el.hasAttribute("popovertarget") ||
          el.hasAttribute("commandfor") ||
          el.hasAttribute("aria-controls") ||
          el.hasAttribute("aria-expanded") ||
          el.hasAttribute("aria-haspopup") ||
          el.hasAttribute("data-slot");
        if (!submitsForm && !declarativeTrigger && !hasInlineClick && isReactMounted(el) && !hasReactActionHandler(el)) {
          if (out.dead_controls.length < 20) {
            out.dead_controls.push({ tag, id: el.id || null, text: labelOf(el), reason: "unbound-react-button" });
          }
        }
      }
    }

    // 2. 44x44px minimum tap targets + 8px target spacing on touch / phone viewports
    if (enforceTouch44) {
      const touchTargets = [];
      for (const el of interactiveCandidates) {
        const cs = getComputedStyle(el);
        if (cs.display === "inline" && el.closest("p, li, figcaption, dd, blockquote")) continue;
        if (el.closest('table td, table th, [role="gridcell"], nav[aria-label*="breadcrumb" i]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.width < minTapPx - 0.5 || r.height < minTapPx - 0.5) {
          if (out.undersized_taps.length < 20) {
            out.undersized_taps.push({
              tag: el.tagName.toLowerCase(),
              id: el.id || null,
              text: labelOf(el),
              width: Math.round(r.width * 10) / 10,
              height: Math.round(r.height * 10) / 10,
            });
          }
        }
        if (r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth) {
          touchTargets.push({
            el,
            text: labelOf(el) || el.tagName.toLowerCase(),
            rect: r,
            group: el.closest('[role="tablist"], [role="radiogroup"], [role="group"], [data-slot="button-group"]'),
          });
        }
      }
      for (let i = 0; i < touchTargets.length && out.crowded_taps.length < 20; i++) {
        for (let j = i + 1; j < touchTargets.length && out.crowded_taps.length < 20; j++) {
          const a = touchTargets[i];
          const b = touchTargets[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          if (a.group && a.group === b.group) continue;
          const dx = Math.max(0, a.rect.left - b.rect.right, b.rect.left - a.rect.right);
          const dy = Math.max(0, a.rect.top - b.rect.bottom, b.rect.top - a.rect.bottom);
          const gap = Math.hypot(dx, dy);
          if (gap < minGapPx - 0.5) {
            out.crowded_taps.push({
              first: a.text,
              second: b.text,
              gap_px: Math.round(gap * 10) / 10,
            });
          }
        }
      }
    }

    // 3. Zero-leaked-engineering-tokens & cognitive-clutter checks
    const isOperatorFleet = /^\/fleet(?:\/|$)/.test(location.pathname || "");
    const visibleText = ((document.querySelector("main, [role=main]") || document.body).innerText || "").slice(0, 80000);
    const specRe = /\b(?:API\.\d{2,4}|UC-?\d{2,4}|(?:FR|NFR)-\d{3,5}|(?:DE|TB|CL)\.\d{1,4})\b/g;
    for (const hit of visibleText.matchAll(specRe)) {
      if (out.leaked_tokens.length >= 20) break;
      out.leaked_tokens.push({ kind: "spec_token", token: hit[0] });
    }
    if (!isOperatorFleet) {
      const fsPrefix = ["", "(?:Users|home)", "[A-Za-z0-9._-]+", "[A-Za-z0-9._/-]+"].join("\\/");
      const pathRe = new RegExp(
        `(?:^|[\\s("'\`])(${fsPrefix}|\\/private\\/tmp\\/[A-Za-z0-9._/-]+|\\b(?:services\\/(?:tenant-api|agent-job|publishing-adapter)|app\\/\\(client\\)|components\\/[a-z0-9-]+\\/[a-z0-9-]+\\.tsx)\\b)`,
        "g",
      );
      for (const hit of visibleText.matchAll(pathRe)) {
        if (out.leaked_tokens.length >= 20) break;
        out.leaked_tokens.push({ kind: "repo_path", token: hit[1] });
      }
    }

    // Cognitive clutter: competing primary CTAs inside a single dialog or header action bar
    for (const scope of document.querySelectorAll('header, [role="dialog"], dialog[open]')) {
      if (!drawn(scope)) continue;
      const primaries = [...scope.querySelectorAll(
        '[data-primary-cta], .bg-button-primary:not(:disabled):not([aria-disabled="true"]), [data-variant="primary"]:not(:disabled):not([aria-disabled="true"])',
      )].filter((el) => drawn(el) && !disabledOf(el));
      if (primaries.length > 2 && out.cognitive_clutter.length < 10) {
        out.cognitive_clutter.push({
          kind: "competing_primary_ctas",
          scope: scope.tagName.toLowerCase(),
          count: primaries.length,
        });
      }
    }
  } catch {
    return out;
  }
  return out;
}

module.exports = { uxFacts, ergonomicsFacts, layoutFacts, windowLayout, textFacts, smallTaps, radii, headerFacts, frames, charts, mainHtml, describeFocus, focusableCount, controlLabels, jumpLinks, choices, adLook, runAxe, paintProbe, paintFacts };
