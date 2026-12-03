// Compares the windows of two runs, window name by window name, for each walk both runs share.
// node window-diff.js <before-run-dir> <after-run-dir>
// Stdout is one JSON line per window: walk, window, before and after cost, first line, and what changed.
// After a walk's cost rows, a control that moved or left the screen gets a row of its own.
// A window can go when a fix merges two screens, so gone is reported, not failed.
// Exit 0 when no window and no walk got costlier. Exit 1 when one did. A moved control does not exit 1. Exit 2 on a missing ledger.
const fs = require("fs");
const path = require("path");

const { labelOf, sayLines } = require("./lib/window-text");
const keyOf = (e) => `${e.name} ${e.size}-${e.theme}`;
const effort = (c) => c.clicks + c.keys;
// A primary control counts as moved when it travels farther than this. Other controls count only when their order changes.
const MOVE_PX = 8;

// The names a walk taps: the controls its click steps target. A move of one of these is a move of a primary control.
const tappedNames = (e) => new Set((e.steps || []).filter((s) => s.do === "click" && s.on && s.on.name).map((s) => s.on.name.toLowerCase()));

function walksOf(runDir) {
  const file = path.join(runDir, "ledger.json");
  if (!fs.existsSync(file)) throw new Error(`${runDir} holds no ledger.json`);
  const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
  return new Map(ledger.experiences.map((e) => [keyOf(e), { windows: e.windows || [], tapped: tappedNames(e) }]));
}

const firstLines = (windows) => {
  const said = sayLines(windows);
  return new Map(windows.map((w) => [labelOf(w), said.get(w)[0] || ""]));
};

// order counts only the controls both windows hold, so a new control does not move every later one.
// A ledger with no x and y never reports a move.
function keyedControls(controls) {
  const seen = {};
  return new Map((controls || []).map((c) => {
    const base = `${c.role}|${c.name.toLowerCase()}`;
    seen[base] = (seen[base] ?? -1) + 1;
    return [`${base}|${seen[base]}`, c];
  }));
}

const placed = (c) => Number.isFinite(c.x) && Number.isFinite(c.y);

function moves(a, b, tapped) {
  const before = keyedControls(a.controls);
  const after = keyedControls(b.controls);
  const rank = (map) => new Map([...map.keys()].filter((k) => before.has(k) && after.has(k)).map((k, i) => [k, i]));
  const rankBefore = rank(before);
  const rankAfter = rank(after);
  const rows = [];
  for (const [key, was] of before) {
    const primary = tapped.has(was.name.toLowerCase());
    const label = `${was.role} ${was.name}`;
    if (!after.has(key)) {
      if (!placed(was)) continue;
      rows.push({ control: label, primary, changed: "control left the screen", px: null, before: { order: [...before.keys()].indexOf(key), x: was.x, y: was.y }, after: { order: null, x: null, y: null } });
      continue;
    }
    const now = after.get(key);
    if (!placed(was) || !placed(now)) continue;
    const px = Math.round(Math.hypot(now.x - was.x, now.y - was.y));
    const reordered = rankBefore.get(key) !== rankAfter.get(key);
    if (reordered || (primary && px > MOVE_PX)) rows.push({ control: label, primary, changed: "control moved", px, before: { order: rankBefore.get(key), x: was.x, y: was.y }, after: { order: rankAfter.get(key), x: now.x, y: now.y } });
  }
  return rows;
}

function compare(beforeDir, afterDir) {
  const before = walksOf(beforeDir);
  const after = walksOf(afterDir);
  const rows = [];
  for (const [walk, oldWalk] of before) {
    if (!after.has(walk)) continue;
    const nowWalk = after.get(walk);
    const old = oldWalk.windows;
    const now = nowWalk.windows;
    const oldLines = firstLines(old);
    const newLines = firstLines(now);
    const labels = [...new Set([...old.map(labelOf), ...now.map(labelOf)])];
    const total = (ws) => ws.reduce((n, w) => n + effort(w.cost), 0);
    rows.push({ walk, window: "whole walk", changed: total(now) > total(old) ? "costlier" : total(now) < total(old) ? "cheaper" : "same cost", before: { windows: old.length, taps_and_keys: total(old) }, after: { windows: now.length, taps_and_keys: total(now) } });
    for (const window of labels) {
      const a = old.find((w) => labelOf(w) === window);
      const b = now.find((w) => labelOf(w) === window);
      const changed = !a ? "new" : !b ? "gone" : effort(b.cost) > effort(a.cost) ? "costlier" : effort(b.cost) < effort(a.cost) ? "cheaper" : "same cost";
      rows.push({ walk, window, changed, before: a ? { cost: a.cost, first_line: oldLines.get(window) } : null, after: b ? { cost: b.cost, first_line: newLines.get(window) } : null });
    }
    for (const w of old) {
      const v = now.find((x) => labelOf(x) === labelOf(w));
      if (!v) continue;
      for (const m of moves(w, v, oldWalk.tapped)) rows.push({ walk, window: labelOf(w), ...m });
    }
  }
  return rows;
}

try {
  const [beforeDir, afterDir] = process.argv.slice(2);
  if (!beforeDir || !afterDir) throw new Error("usage: node window-diff.js <before-run-dir> <after-run-dir>");
  const rows = compare(path.resolve(beforeDir), path.resolve(afterDir));
  rows.forEach((row) => console.log(JSON.stringify(row)));
  process.exitCode = rows.some((r) => r.changed === "costlier") ? 1 : 0;
} catch (e) {
  console.error(e.message || e);
  process.exitCode = 2;
}
