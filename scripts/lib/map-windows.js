// The journey window by window: one row per screen, our visitors beside each rival at the same step.
// Reads the windows in the ledger, the review notes in windows.json, and the findings that name a window.
const fs = require("fs");
const path = require("path");
const { esc, table } = require("./html");
const { labelOf, sayLines } = require("./window-text");

const TEXT_LINES = 4;

const words = (label) => label.replace(/-/g, " ");

// windows.json holds one note per window the review read: site, visitor, n, question, answers.
function readNotes(runDir) {
  const file = path.join(runDir, "windows.json");
  if (!fs.existsSync(file)) return [];
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(data) ? data : data.windows || [];
}

// A rival walk runs on its own base address, so it lands in <run-dir>/rivals/<run id>/. Its screenshots are read from there.
function rivalEntries(runDir) {
  const dir = path.join(runDir, "rivals");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().filter((id) => fs.existsSync(path.join(dir, id, "ledger.json"))).flatMap((id) => {
    const ledger = JSON.parse(fs.readFileSync(path.join(dir, id, "ledger.json"), "utf8"));
    return ledger.experiences.map((e) => ({ ...e, windows: (e.windows || []).map((w) => ({ ...w, shot: path.join("rivals", id, w.shot) })) }));
  });
}

function windowsModel({ ledger, findings, runDir }) {
  const all = [...ledger.experiences, ...rivalEntries(runDir)].filter((e) => (e.windows || []).length);
  // A walk run in two themes on a one-theme site shows the same windows twice. Keep the first unless the words differ.
  const sameWords = (a, b) => a.windows.length === b.windows.length && a.windows.every((w, i) => w.text === b.windows[i].text);
  const entries = all.filter((e, i) => !all.slice(0, i).some((d) => d.site === e.site && d.name === e.name && d.size === e.size && sameWords(d, e)));
  const themed = new Set(entries.filter((e) => entries.some((d) => d !== e && d.site === e.site && d.name === e.name && d.size === e.size)).map((e) => e));
  if (!entries.length) return null;
  const notes = readNotes(runDir);
  const labels = [];
  const add = (label) => labels.includes(label) || labels.push(label);
  entries.filter((e) => (e.site || "ours") === "ours").forEach((e) => e.windows.forEach((w) => add(labelOf(w))));
  entries.forEach((e) => e.windows.forEach((w) => add(labelOf(w))));
  const said = new Map(entries.flatMap((e) => [...sayLines(e.windows)]));
  const cellsFor = (label, ours) => entries
    .filter((e) => ((e.site || "ours") === "ours") === ours)
    .flatMap((e) => e.windows.filter((w) => labelOf(w) === label).map((w) => ({
      site: e.site || "ours",
      who: [e.site && e.site !== "ours" ? e.site : null, e.visitor || e.name, e.size, themed.has(e) ? e.theme : null].filter(Boolean).join(", "),
      shot: w.shot,
      lines: said.get(w).slice(0, TEXT_LINES),
      cost: w.cost,
      note: notes.find((n) => (n.site || "ours") === (e.site || "ours") && n.visitor === (e.visitor || e.name) && n.n === w.n),
    })));
  return labels.map((label) => ({
    label,
    ours: cellsFor(label, true),
    rivals: cellsFor(label, false),
    findings: findings.filter((f) => f.window === label),
  }));
}

function cellHtml(c) {
  const cost = `${c.cost.clicks} taps, ${c.cost.keys} keys, ${Math.round(c.cost.scroll_px)} px scroll to get here`;
  const note = c.note ? `<p><strong>Asks:</strong> ${esc(c.note.question)}<br><strong>First line answers it:</strong> ${esc(c.note.answers)}</p>` : "";
  return `<div class='shot'><img src='${esc(c.shot)}' alt='${esc(c.who)}'><p>${esc(c.who)}</p><p class='sub'>${c.lines.map(esc).join("<br>")}</p><p class='sub'>${esc(cost)}</p>${note}</div>`;
}

function windowsHtml(rows) {
  if (!rows) return "";
  const body = rows.map((r) => {
    const fixes = r.findings.map((f) => `${esc(f.code || "")} ${esc(f.problem)}. Fix: ${esc(f.fix)}`).join("<br>");
    return [
      `<b>${esc(words(r.label))}</b>`,
      `<div class='film'>${r.ours.map(cellHtml).join("") || "<span class='muted'>Not on our site</span>"}</div>`,
      `<div class='film'>${r.rivals.map(cellHtml).join("") || "<span class='muted'>No rival walked</span>"}</div>`,
      fixes || "<span class='muted'>None</span>",
    ];
  });
  return `<h2>Window by window</h2>\n<p class='sub'>Every screen a visitor sees, in order. Our walks on the left, the rivals at the same step beside them.</p>\n${table(["Step", "Ours", "Rivals", "What to change"], body)}`;
}

module.exports = { windowsModel, windowsHtml };
