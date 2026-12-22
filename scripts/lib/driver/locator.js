// Functions that run inside the page. Each one must stay self-contained, because a driver
// serializes it with toString(). Both drivers call these, so one target finds one element.

// What a visitor perceives: role, accessible name, visibility, the controls, and what sits at the top of the screen.
// Defined once here. inPage() builds each page function so its source carries this block.
// Name match is exact after trim, case-insensitive.
function visitorView() {
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const sized = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const exposed = (el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[aria-hidden="true"]');

  const INPUT_ROLES = { button: "button", submit: "button", reset: "button", image: "button", checkbox: "checkbox", radio: "radio", range: "slider", number: "spinbutton", search: "searchbox" };
  const TAG_ROLES = { button: "button", textarea: "textbox", nav: "navigation", main: "main", output: "status", ul: "list", ol: "list", li: "listitem", form: "form", table: "table", dialog: "dialog", progress: "progressbar", aside: "complementary", footer: "contentinfo", article: "article", hr: "separator", option: "option", fieldset: "group", summary: "button", img: "img", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading" };
  const FROM_CONTENT = new Set(["button", "link", "heading", "tab", "menuitem", "option", "checkbox", "radio", "switch", "cell", "columnheader", "rowheader", "treeitem", "listitem"]);

  const roleOf = (el) => {
    const explicit = (el.getAttribute("role") || "").trim().split(/\s+/)[0];
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if ((tag === "a" || tag === "area") && el.hasAttribute("href")) return "link";
    if (tag === "select") return el.multiple || el.size > 1 ? "listbox" : "combobox";
    if (tag === "input") return el.hasAttribute("list") ? "combobox" : INPUT_ROLES[el.type] || "textbox";
    return TAG_ROLES[tag] || null;
  };

  const nameOf = (el, role) => {
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const text = norm(by.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" "));
      if (text) return text;
    }
    const label = norm(el.getAttribute("aria-label"));
    if (label) return label;
    if (el.labels && el.labels.length) {
      const text = norm([...el.labels].map((l) => l.textContent).join(" "));
      if (text) return text;
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "input" && /^(button|submit|reset)$/.test(el.type)) return norm(el.value) || { submit: "Submit", reset: "Reset" }[el.type] || "";
    if (tag === "img" || (tag === "input" && el.type === "image")) return norm(el.getAttribute("alt"));
    if (tag === "fieldset") return norm(el.querySelector("legend")?.textContent);
    const field = tag === "input" || tag === "select" || tag === "textarea";
    if (!field && FROM_CONTENT.has(role)) {
      const text = norm(el.innerText ?? el.textContent);
      if (text) return text;
    }
    return norm(el.getAttribute("title")) || norm(el.getAttribute("placeholder"));
  };

  // true or false for a control with an on-off state, null for any other. Native inputs first, then the aria attributes.
  const stateOf = (el) => {
    if (el.matches("input[type=checkbox], input[type=radio]")) return el.checked;
    for (const attr of ["aria-checked", "aria-pressed", "aria-selected"]) {
      const value = el.getAttribute(attr);
      if (value !== null) return value === "true";
    }
    return null;
  };

  const describe = (el) => {
    if (!el) return "";
    const role = roleOf(el);
    return [role || el.tagName.toLowerCase(), nameOf(el, role)].filter(Boolean).join(" ").slice(0, 80);
  };

  // Visible links and buttons in document order. nth counts earlier controls with the same role and name.
  const controls = () => {
    const seen = {};
    const out = [];
    for (const el of document.querySelectorAll("*")) {
      const role = roleOf(el);
      if ((role !== "link" && role !== "button") || !exposed(el) || !sized(el)) continue;
      const name = nameOf(el, role);
      const key = `${role}|${name.toLowerCase()}`;
      const nth = seen[key] || 0;
      seen[key] = nth + 1;
      out.push({ role, name, nth, href: el.getAttribute("href"), target: el.getAttribute("target"), download: el.hasAttribute("download"), disabled: el.disabled === true || el.getAttribute("aria-disabled") === "true" });
    }
    return out;
  };

  const pinned = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const position = getComputedStyle(n).position;
      if (position === "fixed" || position === "sticky") return true;
    }
    return false;
  };

  // The first named element that shows on the screen and does not ride along with it.
  const topElement = () => {
    for (const el of document.body.querySelectorAll("*")) {
      const role = roleOf(el);
      const r = el.getBoundingClientRect();
      if (!role || r.bottom <= 0 || r.top >= innerHeight || !sized(el) || !exposed(el)) continue;
      if (nameOf(el, role) && !pinned(el)) return el;
    }
    return null;
  };

  return { norm, sized, exposed, roleOf, nameOf, stateOf, describe, controls, topElement };
}

// Rebuilds fn as one self-contained function, because a driver sends a function to the page as its source text.
// fn takes (view, a, b). A page call passes its argument as a. An element call passes the element as a and its argument as b.
function inPage(fn) {
  return new Function("a", "b", `return (${fn})((${visitorView})(), a, b);`);
}

const findInPage = inPage(function ({ norm, sized, exposed, roleOf, nameOf }, { target, visible }) {
  if (target.css) {
    for (const el of document.querySelectorAll(target.css)) {
      if (!visible || (sized(el) && exposed(el))) return el;
    }
    return null;
  }

  let skip = target.nth || 0;
  const wanted = target.name === undefined ? null : norm(target.name).toLowerCase();
  for (const el of document.querySelectorAll("*")) {
    const role = roleOf(el);
    if (role !== target.role) continue;
    if (!exposed(el) || (visible && !sized(el))) continue;
    if ((wanted === null || nameOf(el, role).toLowerCase() === wanted) && skip-- === 0) return el;
  }
  return null;
});

const controlsInPage = inPage((view) => view.controls());

// The five facts a tap can change. hash is the address fragment and text_hash a short hash of the visible text.
const effectInPage = inPage(function (view) {
  const hashOf = (text) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16);
  };
  const active = document.activeElement;
  const idle = active === document.body || active === document.documentElement;
  return {
    scroll_y: Math.round(scrollY),
    hash: location.hash,
    focused: idle ? "" : view.describe(active),
    top_element: view.describe(view.topElement()),
    text_hash: hashOf(document.body.innerText),
  };
});

// One window: the address, the text a visitor can see without scrolling, and the controls on that screen.
// Text nodes group by their nearest block, so one line is one paragraph, label, or button.
// A hit test at each piece keeps only what sits on top, so a page under an overlay does not count.
const windowInPage = inPage(function ({ norm, sized, exposed, roleOf, nameOf, stateOf, describe }, cap) {
  const CONTROL_ROLES = new Set(["button", "link", "textbox", "searchbox", "spinbutton", "checkbox", "radio", "combobox", "listbox", "slider", "switch", "tab", "option", "menuitem"]);
  const inView = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  const blockOf = (el) => {
    for (let n = el; n; n = n.parentElement) if (!getComputedStyle(n).display.startsWith("inline")) return n;
    return el;
  };
  const lines = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let lastBlock = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = norm(node.textContent);
    const el = node.parentElement;
    if (!text || !el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName) || !exposed(el)) continue;
    range.selectNodeContents(node);
    const r = range.getClientRects()[0];
    if (!r || !inView(r)) continue;
    const hit = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1));
    if (!hit || !(el.contains(hit) || hit.contains(el))) continue;
    const block = blockOf(el);
    if (block === lastBlock) lines[lines.length - 1] += ` ${text}`;
    else lines.push(text);
    lastBlock = block;
  }
  const controls = [];
  for (const el of document.querySelectorAll("*")) {
    const role = roleOf(el);
    if (!CONTROL_ROLES.has(role) || !exposed(el) || !sized(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) continue;
    const hit = document.elementFromPoint(Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1));
    const reached = hit && (el.contains(hit) || hit.contains(el) || [...(el.labels || [])].some((l) => l.contains(hit)));
    if (inView(r) && reached) {
      const state = stateOf(el);
      controls.push({ role, name: nameOf(el, role).slice(0, 80), label: norm(el.innerText).slice(0, 80), width: Math.round(r.width), height: Math.round(r.height), x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), top: Math.round(r.top), href: el.getAttribute("href"), ...(state !== null && { checked: state }) });
    }
  }
  const text = lines.map((line) => line.replace(/ ([,.;:!?%])/g, "$1")).join("\n");
  const active = document.activeElement;
  const focused = active === document.body || active === document.documentElement ? "" : describe(active);
  return { path: location.pathname + location.search, text: text.length > cap ? `${text.slice(0, cap)}…` : text, controls, focused };
});

function probeInPage(el) {
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const tag = el.tagName.toLowerCase();
  const field = tag === "input" || tag === "select" || tag === "textarea";
  const valueLength = field ? String(el.value).length : el.isContentEditable ? el.textContent.length : 0;
  const transitions = cs.transitionDuration.split(",").map((d) => (d.trim().endsWith("ms") ? parseFloat(d) : parseFloat(d) * 1000));
  const control = el.closest("button, input");
  const submit = !!control && (control.matches("button[type=submit], input[type=submit], input[type=image]") || (!!control.form && control.type === "submit"));
  return {
    tag,
    type: tag === "input" ? el.type : null,
    width: Math.round(r.width * 10) / 10,
    height: Math.round(r.height * 10) / 10,
    font_size: parseFloat(cs.fontSize),
    y: Math.round(r.top + scrollY),
    autocomplete: el.getAttribute("autocomplete"),
    inputmode: el.getAttribute("inputmode"),
    had_value: valueLength > 0,
    value_length: valueLength,
    transition_ms: Math.max(0, ...transitions),
    focused: el === document.activeElement,
    submit,
  };
}

// Read the whole rendered DOM, including content clipped by the viewport or a panel.
// Never read field values. A partial capture cannot authorize edits.
const inventoryInPage = inPage(async function ({ norm, sized, roleOf, nameOf }) {
  const items = [], incomplete = new Set();
  const clean = value => norm(value).replace(/\b[\w.+-]+@[\w.-]+\.[a-z]+\b/gi, "[email]")
    .replace(/\b(?:bearer\s+\S+|[\w-]{32,}|(?:\d[ -]?){10,})/gi, "[redacted]");
  const root = document.scrollingElement;
  const panels = [root];
  const seen = new Map();
  function collect() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (el.closest("script,style,template,noscript,textarea,[contenteditable],[data-sensitive],[data-private]")) continue;
      if (!el.checkVisibility({visibilityProperty:true, opacityProperty:true})) continue;
      const isText = el !== node;
      const text = isText ? clean(node.nodeValue) : "";
      if (isText && !text) continue;
      if (!isText && !sized(el)) continue;
      if (el.matches("iframe,[aria-rowcount],[aria-setsize],[data-virtualized]") || el.shadowRoot)
        incomplete.add("Inspect " + el.localName + " content and unmounted items");
      if (!isText && el !== root && !panels.includes(el) &&
          ((el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) ||
           (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)))) panels.push(el);
      const role = isText ? "text" : roleOf(el);
      const kind = role || el.localName;
      if (!isText && !role && !el.matches("svg,canvas,video,iframe,section,article,details,[aria-label],[tabindex],div,span,i")) continue;
      if (!isText && !role && el.matches("div,span,i") && !el.matches("[aria-label],[tabindex]")) {
        const css = getComputedStyle(el);
        if (css.backgroundImage === "none" && !(el.matches("div") && (css.borderTopWidth !== "0px" || css.boxShadow !== "none"))) continue;
      }
      const name = isText || el.querySelector("[data-sensitive],[data-private],[contenteditable]") ? "" : clean(nameOf(el, role));
      const signature = JSON.stringify([kind,text,name]);
      if (seen.has(node)) {
        if (seen.get(node) !== signature) incomplete.add("Content changed during inspection");
        continue;
      }
      seen.set(node, signature);
      const inspect = !isText && (el.matches("img,canvas,video") || getComputedStyle(el).backgroundImage.includes("url("));
      items.push({id:String(items.length+1), kind, text, name, ...(inspect && {inspect:true})});
    }
  }
  collect();
  // Detect lazy rendering without treating a diagnostic scroll as customer work.
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const original = panels.map(el => [el, el.scrollLeft, el.scrollTop]);
  try {
    for (const [el, x, y] of original) {
      const right = el.scrollWidth - el.clientWidth, end = el.scrollHeight - el.clientHeight;
      if (!right && !end) continue;
      el.scrollTo({left:right,top:end,behavior:"instant"});
      await frame();
      collect();
      if (el.scrollHeight - el.clientHeight !== end || el.scrollWidth - el.clientWidth !== right)
        incomplete.add("Scroll range changed during inspection");
      el.scrollTo({left:x,top:y,behavior:"instant"});
    }
    if (panels.length !== original.length) incomplete.add("New scroll panel appeared during inspection");
  } finally {
    for (const [el,x,y] of original) {
      el.scrollTo({left:x,top:y,behavior:"instant"});
      if (!el.isConnected || el.scrollTop !== y || el.scrollLeft !== x) throw Error("Could not restore inspected scroll position");
    }
  }
  return {items, incomplete:[...incomplete]};
});

function scrollToTarget(el) {
  const r = el.getBoundingClientRect();
  const root = document.scrollingElement;
  let visible = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  const offsets = [[root, root.scrollLeft, root.scrollTop]];
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
    const css = getComputedStyle(p);
    const box = p.getBoundingClientRect();
    const left = box.left + p.clientLeft, top = box.top + p.clientTop;
    if (css.overflowX !== "visible" && (r.left < left || r.right > left + p.clientWidth)) visible = false;
    if (css.overflowY !== "visible" && (r.top < top || r.bottom > top + p.clientHeight)) visible = false;
    offsets.push([p, p.scrollLeft, p.scrollTop]);
  }
  if (visible) return 0;
  el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
  const distance = offsets.reduce((sum,[p,x,y]) => sum + Math.abs(p.scrollLeft-x) + Math.abs(p.scrollTop-y), 0);
  if (!Number.isFinite(distance)) throw Error("Scroll measurement unavailable");
  return distance;
}

// Where a tap lands: the center of the first line box of el that a tap there reaches. A link that wraps has a
// bounding box whose center can fall on other text. reached is false when no line box is reachable, and the
// point is then the center of the bounding box.
function tapPoint(el) {
  const centerOf = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const reaches = ({ x, y }) => {
    const hit = document.elementFromPoint(x, y);
    return hit === el || el.contains(hit);
  };
  const lines = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0).map(centerOf);
  const found = lines.find(reaches);
  return { ...(found || centerOf(el.getBoundingClientRect())), reached: Boolean(found) };
}

// The browser focuses a control before it handles the tap, so the tap is measured from that state.
function focusTarget(el) {
  el.focus({ preventScroll: true });
}

function focusAndSelect(el) {
  el.focus();
  if (typeof el.select === "function") el.select();
  else getSelection().selectAllChildren(el);
}

function scrollPage(px) {
  const y = scrollY;
  scrollBy({ top: px, behavior: "instant" });
  return Math.round(Math.abs(scrollY - y));
}

// Text is what the visitor sees: innerText leaves out script, style, and hidden text.
function readInPage(el, prop) {
  return prop === "value" ? String(el.value ?? "") : (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
}

module.exports = { inventoryInPage, inPage, findInPage, controlsInPage, effectInPage, windowInPage, probeInPage, scrollToTarget, tapPoint, focusTarget, focusAndSelect, scrollPage, readInPage };
