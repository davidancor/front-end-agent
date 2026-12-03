// The plain words of the journey page. A founder reads them, so no id, event name, or pattern shows up here.
// Every sentence comes from one table, and every table row has a fallback for a file that gives no words.
const STAGE_PROPERTIES = require("../schemas/funnel.schema.json").properties.stages.items.properties;
const BODIES = ["hands", "eyes", "brain"];
const UNITS = { sessions: "visits", events: "times", clicks: "clicks from Google", users: "people" };
const SOURCES = { ga4: "Google Analytics", clarity: "Microsoft Clarity", gsc: "Search Console", "search-console": "Search Console", sentry: "Sentry", posthog: "PostHog", file: "an exported file" };

const round1 = (n) => Math.round(n * 10) / 10;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const unitName = (unit) => UNITS[unit] || unit;

function joinWords(list) {
  return list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

const sourceNames = (sources) => joinWords([...new Set(sources.map((s) => SOURCES[s] || s))]);

// A stage property with a title is a story field. The schema holds the names and the labels, so no other file lists them.
const STORY_FIELDS = Object.entries(STAGE_PROPERTIES).filter(([, p]) => p.title).map(([name, p]) => ({ name, label: p.title }));

const storyOf = (stage) => STORY_FIELDS.filter(({ name }) => stage[name]).map(({ name, label }) => ({ label, text: stage[name] }));

const periodText = (p) => (typeof p === "string" ? p : p && p.start ? `${p.start} to ${p.end}` : "");

function screensWords(x) {
  if (!x) return "no scrolling";
  return x <= 0.6 ? "about half a screen of scrolling" : `${plural(x, "screen")} of scrolling`;
}

function effortSentence(effort, size) {
  const tap = size === "phone" ? "tap" : "click";
  return `${plural(effort.clicks, tap)}, ${plural(effort.keys, "keystroke")}, ${screensWords(effort.screens)}`;
}

const targetName = (on) => (on ? on.name || on.label || on.css || on.role || "" : "");
const quoted = (name) => (name.startsWith("the ") ? name : `"${name}"`);
const sentenceStart = (name) => (name.startsWith("the ") ? name[0].toUpperCase() + name.slice(1) : `"${name}"`);

// One row for each flag the runner raises. n is the target's plain name, t is the target record.
const FLAG_SENTENCES = {
  "below-first-screen": ({ n, screens }) => `He scrolls ${plural(screens, "screen")} before he can reach ${quoted(n)}.`,
  "zoom-on-focus": ({ t }) => `The text in the boxes is ${t.font_size} px. An iPhone zooms the page when he taps a box under 16 px.`,
  "retyped-default": ({ n }) => `${quoted(n)} already holds a value, so he deletes it before he types his own.`,
  "small-target": ({ n, t }) => `${sentenceStart(n)} is small to tap: ${Math.round(t.width)} by ${Math.round(t.height)} px. A finger needs about 44.`,
  "no-autocomplete": ({ n }) => `The phone cannot fill in ${quoted(n)} for him.`,
  "digits-on-text-keyboard": ({ n }) => `${sentenceStart(n)} brings up the letters keyboard for a number, so he has to switch to digits.`,
  "no-effect": ({ n }) => `He taps ${quoted(n)} and nothing happens.`,
};

function flagSentences(steps, viewport) {
  const lines = [];
  for (const s of steps) {
    for (const flag of s.flags || []) {
      const make = FLAG_SENTENCES[flag];
      if (make) lines.push(make({ n: targetName(s.on), t: s.target || {}, screens: round1((s.scroll_px || 0) / viewport.height) }));
    }
  }
  return [...new Set(lines)];
}

function caption(step, { size, viewport }) {
  const n = targetName(step.on);
  const verb = size === "phone" ? "Taps" : "Clicks";
  const scrolled = step.scroll_px ? `Scrolls ${plural(round1(step.scroll_px / viewport.height), "screen")}. ` : "";
  const says = {
    clear: `${verb} ${quoted(n)} and deletes the value already there.`,
    type: `Types into ${quoted(n)}.`,
    press: "Moves on to the next field.",
    click: `${verb} ${quoted(n)}.`,
    select: `Picks an option in ${quoted(n)}.`,
    scroll: `Scrolls ${plural(round1((step.scroll_px || 0) / viewport.height), "screen")}.`,
    shot: "Looks at the page.",
  };
  return (step.do === "scroll" ? "" : scrolled) + (says[step.do] || step.do);
}

function caseCaption(step, walk) {
  const typed = walk.value === "" ? "nothing" : `"${walk.value}"`;
  return `Types ${typed} into ${quoted(targetName(step.on))}, then moves on.`;
}

const shouldText = (x) => x.should || `Matches: ${x.matches}`;
const todayText = (x) => x.today_is || x.value || "It does not.";

module.exports = { BODIES, round1, plural, unitName, joinWords, sourceNames, storyOf, periodText, effortSentence, targetName, flagSentences, caption, caseCaption, shouldText, todayText };
