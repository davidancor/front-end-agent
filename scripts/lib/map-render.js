// Turns the journey model into one self-contained html page: no scripts, no external requests.
// Every word outside the technical record is plain. The ids, patterns, and states stay in that record.
const STYLE = require("./map-style");
const { esc, table, lines, list } = require("./html");
const { joinWords, plural } = require("./journey-words");
const { stripHtml } = require("./map-cards");
const { walkHtml } = require("./map-walks");
const { windowsHtml } = require("./map-windows");

const TOP_FINDINGS = 5;
const BOLD_SENTENCES = 2;

function contextHtml({ run, sources }) {
  const where = joinWords(run.sizes.map((s) => `on a ${s}`));
  const data = sources ? ` Visitor numbers from ${sources}.` : "";
  return `<div class='sub'>Walked ${esc(where)}, ${esc(run.date)}.${esc(data)}</div>`;
}

// The first two sentences carry the finding and its numbers, so they are bold.
function headlineHtml(text) {
  if (!text) return "";
  const parts = text.split(/(?<=[.!?])\s+/);
  const bold = parts.slice(0, BOLD_SENTENCES).join(" ");
  const rest = parts.slice(BOLD_SENTENCES).join(" ");
  return `<p class='lead'><b>${esc(bold)}</b>${rest ? ` ${esc(rest)}` : ""}</p>`;
}

const DECISION_HEADERS = ["Exact change", "Proof", "Confidence", "Status"];

function decisionCells(finding, historical) {
  const decision = finding.decision;
  if (!decision) return [esc(finding.fix), "", "", historical ? "Historical" : "No proposed change"];
  const link = decision.href ? `<a href="${esc(decision.href)}">Decision evidence</a>` : "";
  const details = decision.problems.length ? `<div class="sub">${esc(decision.problems.join(". "))}</div>` : "";
  return [esc(decision.change), link, `${decision.confidence}%`, decision.eligible ? "Eligible" : `<span>Pending review</span>${details}`];
}

function coverageHtml(coverage) {
  if (!coverage) return "";
  const taskText = coverage.totalUseCases > 0
    ? `Task complete: ${coverage.taskCompleteUseCases} / ${coverage.totalUseCases} use cases`
    : `Task complete: ${coverage.taskComplete} walks`;
  const items = [
    { text: taskText, cls: coverage.totalUseCases > 0 && coverage.taskCompleteUseCases === coverage.totalUseCases ? "cov-good" : "" },
    { text: `Render only: ${coverage.renderOnly}`, cls: "" },
    { text: `Blocked by product defect: ${coverage.blockedByDefect}`, cls: coverage.blockedByDefect > 0 ? "cov-warn" : "" },
    { text: `Interactive populated: ${coverage.interactivePopulated}`, cls: "" },
    { text: `Passive populated: ${coverage.passivePopulated}`, cls: coverage.passivePopulated > 0 ? "cov-warn" : "" },
  ];
  if (coverage.slowRoutes > 0) {
    items.push({ text: `Slow routes (>3s): ${coverage.slowRoutes}`, cls: "cov-warn" });
  }
  const pills = items.map((i) => `<div class='cov-item${i.cls ? ` ${i.cls}` : ""}'>${esc(i.text)}</div>`).join("");
  return `<div class='cov' role='region' aria-label='Coverage summary'>${pills}</div>`;
}

function requirementsFailuresHtml(failures, historical, showWhenEmpty) {
  if (!failures.length && !showWhenEmpty) return "";
  if (!failures.length) {
    return "<h2>Requirements and task failures</h2>\n<p class='sub'>No requirements or task failures recorded in this run.</p>";
  }
  const headers = ["Code", "Step", "Story / Op / UC / TR", "Defect tag", "Source", "Problem", ...DECISION_HEADERS];
  const rows = failures.map((f) => [
    esc(f.code),
    esc(f.stageLabel),
    esc(f.traceLabel || ""),
    f.defectTag ? `<span class='bad'>${esc(f.defectTag)}</span>` : "",
    esc(f.source || "loopback"),
    esc(f.problem),
    ...decisionCells(f, historical),
  ]);
  return `<h2>Requirements and task failures</h2>\n${table(headers, rows)}`;
}

function topFindingsHtml(findings, historical) {
  const hasTrace = findings.some((f) => f.traceLabel);
  const headers = hasTrace
    ? ["Code", "Step", "Story / Op", "Body", "Method", "Problem", ...DECISION_HEADERS]
    : ["Code", "Step", "Body", "Method", "Problem", ...DECISION_HEADERS];
  const rows = findings.slice(0, TOP_FINDINGS).map((f) =>
    hasTrace
      ? [esc(f.code), esc(f.stageLabel), esc(f.traceLabel || ""), esc(f.body), esc(f.method), esc(f.problem), ...decisionCells(f, historical)]
      : [esc(f.code), esc(f.stageLabel), esc(f.body), esc(f.method), esc(f.problem), ...decisionCells(f, historical)]);
  const eligible = findings.filter((f) => f.decision?.eligible);
  const choices = eligible.length
    ? `<fieldset><legend>Eligible codes</legend>${eligible.map((f) =>
      `<label><input type="checkbox" value="${esc(f.code)}" aria-label="Select ${esc(f.code)}"> ${esc(f.code)}</label>`).join(" ")}<p>Record selected codes in the handoff. Implementation requires explicit approval.</p></fieldset>`
    : "<p>No eligible codes.</p>";
  return `<h2>The top ${Math.min(TOP_FINDINGS, findings.length)} problems</h2>\n${table(headers, rows)}\n${choices}`;
}

function customerHtml(customer) {
  if (!customer) return "";
  const head = "<div class='k' style='margin-top:0'>The customer, from your brand files</div>";
  if (typeof customer === "string") return `<div class='cust'><div>${head}</div><pre>${esc(customer)}</pre></div>`;
  const who = customer.who ? `<b>${esc(customer.who.replace(/\.$/, ""))}.</b> ` : "";
  const source = customer.source ? `<p class='sub' style='margin:8px 0 0'>Source: ${esc(customer.source)}</p>` : "";
  const hurts = (customer.hurts || []).length ? `<div><div class='k' style='margin-top:0'>What hurts him</div>${list(customer.hurts)}</div>` : "";
  return `<div class='cust'><div>${head}<p style='margin:6px 0 0'>${who}${esc(customer.about || "")}</p>${source}</div>${hurts}</div>`;
}

function journeyHtml(j) {
  const goal = /[.!?]$/.test(j.goal) ? j.goal : `${j.goal}.`;
  const leads = j.leadsInto ? ` It leads into the journey "${j.leadsInto}".` : "";
  return [
    `<h2>Journey ${j.number}${j.main ? " (the main one)" : ""}: ${esc(j.title)}</h2>`,
    `<div class='sub'>${esc(goal + leads)}</div>`,
    stripHtml(j.steps),
    ...j.walks.map(walkHtml),
  ].join("\n");
}

function approvalTable(rows) {
  const cells = rows.map((r, i) => [String(i + 1), esc(r.goal), r.flagging.length ? lines(r.flagging.map((p) => (p.code ? `${p.text} (${p.code})` : p.text))) : "Nothing. All of it works today."]);
  return table(["", "The walk", "It will keep flagging, until fixed"], cells);
}

function approvingHtml(rows) {
  const intro = `If you say yes, the robot keeps ${rows.length === 1 ? "this walk" : `these ${plural(rows.length, "walk")}`} and repeats ${rows.length === 1 ? "it" : "them"} on every review.`;
  return `<h2>What you are approving</h2>\n${rows.length ? `<p>${intro}</p>\n${approvalTable(rows)}` : "<p>Nothing new is proposed in this run.</p>"}`;
}

function savedHtml(rows) {
  return `<h2>Saved walks</h2>\n${rows.length ? approvalTable(rows) : "<p>No saved walks in this run.</p>"}`;
}

function allFindingsHtml(findings, historical) {
  const hasTrace = findings.some((f) => f.traceLabel);
  const headers = hasTrace
    ? ["Code", "Step", "Story / Op", "Body", "Method", "Problem", "Evidence", ...DECISION_HEADERS, "Who it touches", "Effort", "Skill"]
    : ["Code", "Step", "Body", "Method", "Problem", "Evidence", ...DECISION_HEADERS, "Who it touches", "Effort", "Skill"];
  const rows = findings.map((f) =>
    hasTrace
      ? [esc(f.code), esc(f.stageLabel), esc(f.traceLabel || ""), esc(f.body), esc(f.method), esc(f.problem), list((f.evidence || []).map((e) => `${e.kind}: ${e.what}`)), ...decisionCells(f, historical), esc(f.impact ?? ""), esc(f.effort ?? ""), esc(f.skill ?? "")]
      : [esc(f.code), esc(f.stageLabel), esc(f.body), esc(f.method), esc(f.problem), list((f.evidence || []).map((e) => `${e.kind}: ${e.what}`)), ...decisionCells(f, historical), esc(f.impact ?? ""), esc(f.effort ?? ""), esc(f.skill ?? "")]);
  return `<h2>Every problem found</h2>\n${table(headers, rows)}`;
}

function technicalHtml({ run, technical }) {
  const d = run.driver || {};
  const reason = d.fallback_reason ? ` The project tool failed: ${d.fallback_reason}` : "";
  const head = `<p class='sub'>Run ${esc(run.id)}. Base ${esc(run.base)}. Browser tool: ${esc(d.tool)} ${esc(d.version)}, from the ${esc(d.from)}, ${plural(d.launches ?? 1, "launch")}.${esc(reason)}</p>`;
  const walks = technical.map((t) => {
    const rows = t.rows.map((r) => [esc(r.step), esc(r.matches), esc(r.today), esc(r.value), esc(r.state), esc(r.code)]);
    const grid = rows.length ? table(["Step", "Pattern", "Today pattern", "Value seen", "State", "Code"], rows) : "";
    return `<h4>${esc(t.walk)}</h4>${t.error ? `<p class='sub'>Stopped at ${esc(t.error)}</p>` : ""}${grid}`;
  });
  return `<details><summary>Technical record</summary>${head}${walks.join("")}</details>`;
}

function squintHtml(squint) {
  if (!squint || !squint.length) return "";
  const cards = squint.map((s) => {
    const l = s.loudest;
    const isAction = l && /^(a|button)$/i.test(l.tag || "");
    const verdict = !l
      ? "<span class='bad'>No dominant element measured</span>"
      : isAction
        ? `<span class='good'>Pass: ${esc(l.text || l.target)} (${esc(l.tag)}, contrast ${esc(l.contrast)})</span>`
        : `<span class='bad'>Fail: ${esc(l.text || l.target)} (${esc(l.tag)}, contrast ${esc(l.contrast)}) won over the primary CTA</span>`;
    return `<div class='shot wide'><a href='${esc(s.shot)}' target='_blank'><img src='${esc(s.shot)}' alt='8px blur ${esc(s.size)} ${esc(s.theme)}'></a><p><b>${esc(s.size)} · ${esc(s.theme)} (${esc(s.blur_px)}px blur)</b></p><p class='sub'>${verdict}</p></div>`;
  }).join("");
  return `<h2>Squint test (8px landing blur)</h2>\n<p class='sub'>An 8 CSS pixel blur smears body copy and leaves the single loudest visual focus. The primary CTA should win.</p>\n<div class='film'>${cards}</div>`;
}

function cognitiveHtml(cognitive, withFindings) {
  if (!withFindings || !cognitive) return "";
  const { bodies, laws } = cognitive;
  const bodyLine = `<p class='sub'>Findings by human body: <b>${bodies.brain} brain (cognitive load)</b> · <b>${bodies.hands} hands (motor effort)</b> · <b>${bodies.eyes} eyes (visual load)</b>.</p>`;
  const rows = laws.map((law) => [
    esc(law.name),
    esc(law.focus),
    law.codes.length ? `<span class='bad'>Flagged: ${esc(law.codes.join(", "))}</span>` : "<span class='good'>No defect flagged</span>",
  ]);
  return `<h2>Cognitive load and Laws of UX scorecard</h2>\n${bodyLine}\n${table(["Law", "What it tests", "Status in this run"], rows)}`;
}

function effortSummaryHtml(items, withFindings) {
  if (!withFindings || !items || !items.length) return "";
  const rows = items.map((i) => [
    esc(i.code),
    `<b>${esc(i.action)}</b>`,
    esc(i.change),
    esc(i.reason),
    `${esc(i.confidence)}%`,
    i.eligible ? "<span class='good'>Eligible (&gt;90%)</span>" : "Pending",
  ]);
  return `<h2>Customer effort audit (keep, cut, consolidate, show conditionally, relocate, emphasize, add)</h2>\n<p class='sub'>From <code>customer-effort.md</code>: every element is tested for unnecessary effort, finite human attention, and whether an icon or diagram saves more work than text.</p>\n${table(["Code", "Action", "Exact change", "Attention &amp; effort rationale", "Confidence", "Gate"], rows)}`;
}

function methodsHtml(methods) {
  if (!methods || !methods.length) return "";
  const blocks = methods.map((m) =>
    `<details open><summary><b>${esc(m.name)}</b> <span class='sub'>(${esc(m.file)})</span></summary><pre style='white-space:pre-wrap;overflow-x:auto'>${esc(m.text)}</pre></details>`
  ).join("\n");
  return `<h2>UX methods and interaction states</h2>\n<p class='sub'>Formal review sheets written under <code>methods/</code>: interaction states, state machine, error handling, plain words, micro-interactions, and layout checklist.</p>\n${blocks}`;
}

function renderPage({ model, windows, title, customer, headline, withFindings }) {
  const parts = [
    `<h1>${esc(title)}</h1>`,
    contextHtml(model),
    headlineHtml(headline),
    coverageHtml(model.coverage),
    withFindings ? requirementsFailuresHtml(model.requirementsFailures || [], model.historical, Boolean(model.app && model.coverage)) : "",
    withFindings ? topFindingsHtml(model.findings, model.historical) : "",
    squintHtml(model.squint),
    cognitiveHtml(model.cognitive, withFindings),
    effortSummaryHtml(model.effortSummary, withFindings),
    methodsHtml(model.methods),
    customerHtml(customer),
    ...model.journeys.map(journeyHtml),
    windowsHtml(windows),
    approvingHtml(model.approving),
    savedHtml(model.saved),
    withFindings ? allFindingsHtml(model.findings, model.historical) : "",
    technicalHtml(model),
  ];
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<style>${STYLE}</style>\n</head>\n<body>\n${parts.filter(Boolean).join("\n")}\n</body>\n</html>\n`;
}

module.exports = { renderPage };
