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
  // Historical reports collapsed equal themes. New visits retain their own evidence.
  const sameWords = (a, b) => a.windows.length === b.windows.length && a.windows.every((w, i) => w.text === b.windows[i].text);
  const entries = all.filter((e, i) => e.windows.some((w) => w.visit_id) ||
    !all.slice(0, i).some((d) => d.site === e.site && d.name === e.name && d.size === e.size && sameWords(d, e)));
  if (!entries.length) return null;
  const notes = readNotes(runDir);
  const rows = new Map();
  const ordered = [...entries].sort((a, b) => Number((b.site || "ours") === "ours") - Number((a.site || "ours") === "ours"));
  for (const entry of ordered) {
    const { site = "ours", name, visitor = name, size, theme, windows } = entry;
    const themed = windows.some((w) => w.visit_id) ||
      entries.some((other) => other !== entry && other.site === entry.site && other.name === name && other.size === size);
    const said = sayLines(windows);
    const occurrences = new Map();
    for (const window of windows) {
      const label = labelOf(window);
      const occurrence = (occurrences.get(label) || 0) + 1;
      occurrences.set(label, occurrence);
      const key = JSON.stringify([label, window.visit_id ? occurrence : 1]);
      if (!rows.has(key)) rows.set(key, {
        label: occurrence > 1 && window.visit_id ? `${label} (${occurrence})` : label,
        ours: [], rivals: [],
        findings: findings.filter((f) => !f.decision && f.window === label && occurrence === 1),
      });
      const row = rows.get(key);
      row[site === "ours" ? "ours" : "rivals"].push({
        who: [site !== "ours" ? site : null, visitor, size, themed ? theme : null].filter(Boolean).join(", "),
        shot: window.shot,
        visit: window.visit_id ? window.n : null,
        lines: said.get(window).slice(0, TEXT_LINES),
        cost: window.cost,
        note: notes.find((n) => (n.site || "ours") === site &&
          (!n.visitor || n.visitor === visitor) &&
          (window.visit_id && n.visit_id
            ? n.visit_id === window.visit_id && (!n.name || n.name === name) && (!n.size || n.size === size) && (!n.theme || n.theme === theme)
            : n.n === window.n)),
      });
      if (site === "ours") row.findings.push(...findings.filter(({ decision }) => {
        const state = decision?.state;
        return state && state.name === name && state.size === size && state.theme === theme && state.visit_id === window.visit_id;
      }));
    }
  }
  return [...rows.values()];
}

function cellHtml(c) {
  const cost = `${c.cost.clicks} taps, ${c.cost.keys} keys, ${Math.round(c.cost.scroll_px)} px scroll to get here`;
  const note = c.note ? `<p><strong>Asks:</strong> ${esc(c.note.question)}<br><strong>First line answers it:</strong> ${esc(c.note.answers)}</p>` : "";
  const visit = c.visit ? `<p class="sub">Visit ${esc(c.visit)}</p>` : "";
  return `<div class='shot'><img src='${esc(c.shot)}' alt='${esc(c.who)}'><p>${esc(c.who)}</p>${visit}<p class='sub'>${c.lines.map(esc).join("<br>")}</p><p class='sub'>${esc(cost)}</p>${note}</div>`;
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
