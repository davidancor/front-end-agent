// Functions that run inside the page for the zoom, forced colors, and reduced motion passes.
// Each stays self-contained, because a driver serializes it with toString(). zoomProbe and forcedProbe keep
// their state on window, so the call that reads is the call that follows the one that stored.

// Two animation frames, or 150 ms when the tab never paints. Called after the page changes size or media,
// before a probe reads it.
function settleInPage() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(finish));
    setTimeout(finish, 150);
  });
}

// op "base" stores the controls and text blocks on the first screen at 100 percent.
// op "read" measures the same elements after the browser changed the viewport to a zoom level.
// A control or a text block is reported only when it lost more of itself than it did at 100 percent.
function zoomProbe({ op, viewport }) {
  const de = document.documentElement;
  const px = (value) => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  };
  const clip = (value, n) => (value || "").trim().replace(/\s+/g, " ").slice(0, n);
  const drawn = (el) => {
    try {
      return !!el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    } catch {
      return false;
    }
  };
  const area = (b) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
  const meet = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const selectorOf = (el) => {
    if (el.id) return "#" + CSS.escape(el.id);
    const classes = [...(el.classList || [])].slice(0, 2).map((name) => "." + CSS.escape(name));
    return el.tagName.toLowerCase() + classes.join("");
  };
  const SKIPPED = "script, style, noscript, svg, template";
  const CONTROLS = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=spinbutton], [role=combobox], [role=textbox]";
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

  // What the visitor cannot see of a box: the part past the page sides, and the part an ancestor clips.
  // A fixed box escapes every ancestor. An absolute box escapes the ancestors before its containing block.
  const lostOf = (box, el, includeSelf) => {
    const sides = { left: 0, right: Math.min(de.clientWidth, viewport.width), top: -1e9, bottom: 1e9 };
    let kept = meet(box, sides);
    const whole = area(box);
    const pageLost = whole - area(kept);
    let pos = includeSelf ? "static" : getComputedStyle(el).position;
    let node = includeSelf ? el : el.parentElement;
    for (; node && node !== document.body && node !== de; node = node.parentElement) {
      if (pos === "fixed") break;
      const cs = getComputedStyle(node);
      if (pos === "absolute" && cs.position === "static") continue;
      const hideX = cs.overflowX === "hidden" || cs.overflowX === "clip";
      const hideY = cs.overflowY === "hidden" || cs.overflowY === "clip";
      if (hideX || hideY) {
        const r = node.getBoundingClientRect();
        kept = meet(kept, {
          left: hideX ? r.left + px(cs.borderLeftWidth) : -1e9,
          right: hideX ? r.right - px(cs.borderRightWidth) : 1e9,
          top: hideY ? r.top + px(cs.borderTopWidth) : -1e9,
          bottom: hideY ? r.bottom - px(cs.borderBottomWidth) : 1e9,
        });
      }
      pos = cs.position;
    }
    const clipLost = whole - pageLost - area(kept);
    return { whole, share: whole > 0 ? (pageLost + clipLost) / whole : 0, how: pageLost >= clipLost ? "past the page edge" : "clipped by a container" };
  };

  const measure = (item) => (item.text ? lostOf(textRect(item.el) || { left: 0, top: 0, right: 0, bottom: 0 }, item.el, true) : lostOf(item.el.getBoundingClientRect(), item.el, false));
  const overlapKey = (a, b) => `${a}:${b}`;
  const overlapsOf = (controls) => {
    const found = [];
    const rects = controls.map((c) => (c.el.isConnected && drawn(c.el) ? c.el.getBoundingClientRect() : null));
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (!a || !b || controls[i].el.contains(controls[j].el) || controls[j].el.contains(controls[i].el)) continue;
        const both = meet(a, b);
        const shared = area(both);
        const smaller = Math.min(area(a), area(b));
        if (!(both.right - both.left > 2 && both.bottom - both.top > 2 && smaller > 0 && shared / smaller > 0.2)) continue;
        // Where the overlap is on screen, one of the two must be the element on top. A drawer parked behind another layer is not.
        const x = (both.left + both.right) / 2;
        const y = (both.top + both.bottom) / 2;
        const top = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
        if (top && !controls[i].el.contains(top) && !controls[j].el.contains(top)) continue;
        found.push({ i, j, share: shared / smaller });
      }
    }
    return found;
  };

  if (op === "base") {
    const first = (box) => box && box.bottom > 0 && box.top < viewport.height && box.right > 0 && box.left < viewport.width;
    const controls = [];
    const texts = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (el.closest(SKIPPED) || !drawn(el)) continue;
      const r = el.getBoundingClientRect();
      if (el.matches(CONTROLS) && controls.length < 60 && r.width > 0 && first(r)) controls.push({ el, name: clip(el.getAttribute("aria-label") || el.innerText || el.value || el.getAttribute("title") || el.getAttribute("href") || el.tagName.toLowerCase(), 40) });
      const own = textRect(el);
      if (own && texts.length < 120 && first(own)) texts.push({ el, text: clip(el.textContent, 40) });
    }
    for (const item of [...controls, ...texts]) item.base = measure(item).share;
    window.__feZoom = { controls, texts, overlapped: new Set(overlapsOf(controls).map((o) => overlapKey(o.i, o.j))) };
    return { controls: controls.length, text: texts.length };
  }

  const state = window.__feZoom;
  const report = (items, nameKey) => {
    const out = [];
    for (const item of items) {
      if (!item.el.isConnected || !drawn(item.el)) continue;
      const got = measure(item);
      if (got.share > 0.02 && got.share - item.base > 0.02 && got.whole * got.share > 4) out.push({ tag: item.el.tagName.toLowerCase(), target: selectorOf(item.el), text: item[nameKey], lost_share: Math.round(got.share * 100) / 100, how: got.how });
      if (out.length === 10) break;
    }
    return out;
  };
  return {
    scroll_width: de.scrollWidth,
    client_width: de.clientWidth,
    overflow_x_px: Math.max(0, de.scrollWidth - Math.min(de.clientWidth, viewport.width)),
    checked: { controls: state.controls.length, text: state.texts.length },
    cut_off: report(state.controls, "name"),
    overlapped: overlapsOf(state.controls)
      .filter((o) => !state.overlapped.has(overlapKey(o.i, o.j)))
      .slice(0, 10)
      .map((o) => ({ a: state.controls[o.i].name, b: state.controls[o.j].name, share: Math.round(o.share * 100) / 100 })),
    clipped_text: report(state.texts, "text"),
  };
}

// op "before" stores the controls that have a visible boundary and the icons that show ink, anywhere on the page.
// A control is a native one or any element with a widget role, so a div with role=switch counts.
// op "after" runs once forced colors are on. It reports the ones that no longer do.
// A boundary is a border, an outline, a fill that differs from what is behind it, a background image, or a shadow.
function forcedProbe({ op }) {
  const px = (value) => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  };
  const clip = (value, n) => (value || "").trim().replace(/\s+/g, " ").slice(0, n);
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
  const labelledBy = (el) => (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ");
  const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = "#000";
    cx.fillStyle = c;
    cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => Math.round(top[i] * top[3] + under[i] * (1 - top[3])));
  const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) >= 12;
  const canvasColor = () => {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;background-color:Canvas";
    document.documentElement.appendChild(probe);
    const c = rgba(getComputedStyle(probe).backgroundColor);
    probe.remove();
    return c.slice(0, 3);
  };
  const backdropOf = (el, canvas) => {
    const stack = [];
    for (let n = el.parentElement; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 1) break;
    }
    return stack.reduceRight((base, layer) => over(layer, base), canvas);
  };
  const visible = (c) => /\S/.test(c) && c !== "none";
  const boundaryOf = (el, canvas) => {
    const cs = getComputedStyle(el);
    const kinds = [];
    const hasEdge = ["Top", "Right", "Bottom", "Left"].some((side) => px(cs[`border${side}Width`]) > 0 && !/none|hidden/.test(cs[`border${side}Style`]) && rgba(cs[`border${side}Color`])[3] > 0);
    if (hasEdge) kinds.push("border");
    if (!/none|hidden/.test(cs.outlineStyle) && px(cs.outlineWidth) > 0 && rgba(cs.outlineColor)[3] > 0) kinds.push("outline");
    const back = backdropOf(el, canvas);
    const fill = rgba(cs.backgroundColor);
    if (fill[3] > 0 && far(over(fill, back), back)) kinds.push("fill");
    if (visible(cs.backgroundImage)) kinds.push("image");
    if (visible(cs.boxShadow)) kinds.push("shadow");
    return kinds;
  };
  const inkShows = (item, canvas) => {
    const el = item.el;
    const back = backdropOf(el, canvas);
    const shows = (color, opacity) => {
      const c = rgba(color);
      return c[3] * opacity > 0.05 && far(over([c[0], c[1], c[2], c[3] * opacity], back), back);
    };
    if (item.kind === "mask") return shows(getComputedStyle(el).backgroundColor, 1);
    const shapes = [...el.querySelectorAll("path, circle, ellipse, rect, line, polyline, polygon, text, use")];
    if (!shapes.length) return true;
    return shapes.some((shape) => {
      const cs = getComputedStyle(shape);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      const opacity = parseFloat(cs.opacity);
      const filled = cs.fill !== "none" && (cs.fill.startsWith("url(") || shows(cs.fill, parseFloat(cs.fillOpacity) * opacity));
      const stroked = cs.stroke !== "none" && px(cs.strokeWidth) > 0 && (cs.stroke.startsWith("url(") || shows(cs.stroke, parseFloat(cs.strokeOpacity) * opacity));
      return filled || stroked;
    });
  };

  if (op === "before") {
    const canvas = canvasColor();
    const controls = [];
    for (const el of document.body.querySelectorAll("button, input:not([type=hidden]), select, textarea, summary, a[href], [role=button], [role=link], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=spinbutton], [role=combobox], [role=textbox]")) {
      if (controls.length === 200) break;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || !drawn(el)) continue;
      const kinds = boundaryOf(el, canvas);
      if (kinds.length) controls.push({ el, kinds });
    }
    const icons = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (icons.length === 100) break;
      if (el.parentElement && el.parentElement.closest("svg")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.width > 64 || r.height > 64 || !drawn(el)) continue;
      const cs = getComputedStyle(el);
      const kind = el.tagName.toLowerCase() === "svg" ? "svg" : cs.maskImage !== "none" || cs.webkitMaskImage !== "none" ? "mask" : null;
      if (kind && inkShows({ el, kind }, canvas)) icons.push({ el, kind, size: Math.round(r.width) + "x" + Math.round(r.height) });
    }
    window.__feForced = { controls, icons };
    return { controls: controls.length, icons: icons.length };
  }

  const state = window.__feForced;
  const canvas = canvasColor();
  const vanishedControls = [];
  for (const item of state.controls) {
    const gone = !item.el.isConnected || !drawn(item.el) || boundaryOf(item.el, canvas).length === 0;
    if (gone && vanishedControls.length < 20) vanishedControls.push({ tag: item.el.tagName.toLowerCase(), target: selectorOf(item.el), text: clip(item.el.getAttribute("aria-label") || labelledBy(item.el) || item.el.innerText || item.el.value, 40), had: item.kinds });
  }
  const vanishedIcons = [];
  for (const item of state.icons) {
    const gone = !item.el.isConnected || !drawn(item.el) || !inkShows(item, canvas);
    if (gone && vanishedIcons.length < 20) vanishedIcons.push({ tag: item.el.tagName.toLowerCase(), target: selectorOf(item.el), kind: item.kind, size: item.size });
  }
  return { controls_checked: state.controls.length, icons_checked: state.icons.length, vanished_controls: vanishedControls, vanished_icons: vanishedIcons };
}

// Animations the browser is running right now, whatever started them.
function runningCount() {
  return document.getAnimations().filter((a) => a.playState === "running" || a.playState === "pending").length;
}

// What still moves once the visitor asked for less motion. running reads getAnimations(). animation_set and
// transition_set read the computed durations, so an animation that already finished still shows.
function motionProbe() {
  const selectorOf = (el) => {
    if (el.id) return "#" + CSS.escape(el.id);
    const classes = [...(el.classList || [])].slice(0, 2).map((name) => "." + CSS.escape(name));
    return el.tagName.toLowerCase() + classes.join("");
  };
  const ms = (t) => (t.endsWith("ms") ? parseFloat(t) : parseFloat(t) * 1000) || 0;
  const list = (value) => value.split(",").map((s) => s.trim());
  const at = (items, i) => items[i % items.length];
  const kindOf = (a) => (a.constructor.name === "CSSAnimation" ? "css-animation" : a.constructor.name === "CSSTransition" ? "css-transition" : "script");
  const running = document.getAnimations().filter((a) => a.playState === "running" || a.playState === "pending");
  const items = running.slice(0, 10).map((a) => {
    const timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : {};
    return {
      target: a.effect && a.effect.target ? selectorOf(a.effect.target) : null,
      kind: kindOf(a),
      name: a.animationName || a.transitionProperty || null,
      duration_ms: Number.isFinite(timing.duration) ? Math.round(timing.duration) : null,
      iterations: timing.iterations === Infinity ? "infinite" : timing.iterations ?? null,
    };
  });

  const animations = new Map();
  const transitions = new Map();
  const touched = { animation: new Set(), transition: new Set() };
  const bump = (map, key, row, el, group) => {
    const entry = map.get(key) || { ...row, count: 0, sample: selectorOf(el) };
    entry.count += 1;
    map.set(key, entry);
    touched[group].add(el);
  };
  for (const el of [document.documentElement, ...document.body.querySelectorAll("*")]) {
    const cs = getComputedStyle(el);
    const names = list(cs.animationName);
    const times = list(cs.animationDuration);
    const counts = list(cs.animationIterationCount);
    names.forEach((name, i) => {
      const duration = ms(at(times, i));
      if (name === "none" || duration <= 0) return;
      const iterations = at(counts, i) === "infinite" ? "infinite" : Number(at(counts, i));
      bump(animations, `${name}|${duration}|${iterations}`, { name, duration_ms: Math.round(duration), iterations }, el, "animation");
    });
    const props = list(cs.transitionProperty);
    const spans = list(cs.transitionDuration);
    props.forEach((property, i) => {
      const duration = ms(at(spans, i));
      if (property === "none" || duration <= 0) return;
      bump(transitions, `${property}|${duration}`, { property, duration_ms: Math.round(duration) }, el, "transition");
    });
  }
  const top = (map) => [...map.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  return {
    media_reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
    running: { count: running.length, items },
    animation_set: { count: touched.animation.size, rules: top(animations) },
    transition_set: { count: touched.transition.size, rules: top(transitions) },
  };
}

module.exports = { settleInPage, zoomProbe, forcedProbe, runningCount, motionProbe };
