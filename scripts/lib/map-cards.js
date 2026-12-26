// The strip of step cards for one journey, with the arrows between them.
const { esc } = require("./html");
const { SMALL_SAMPLE } = require("./contracts");

function countHtml(observations) {
  const [first, ...more] = observations;
  if (!first) return "<div class='n muted'>no visitor data</div>";
  const small = first.count < SMALL_SAMPLE ? ", small sample" : "";
  return [
    `<div class='n'>${first.count} <small>${esc(first.unit)}</small></div><div class='bar'><i style='width:${first.bar}%'></i></div>`,
    `<div class='sub'>${esc(first.period)}${small}</div>`,
    ...more.map((o) => `<div class='sub'>Also: ${o.count} ${esc(o.unit)}</div>`),
  ].join("");
}

function costHtml(card) {
  const none = "not walked in this run";
  return `<div class='k'>What it costs him</div><div>On a phone: ${esc(card.phone || none)}${card.phone ? "." : ""}</div><div class='sub'>On a desktop: ${esc(card.desktop || none)}${card.desktop ? "." : ""}</div>`;
}

function hurtsHtml(card) {
  const items = [
    ...card.problems.map((p) => `<li class='bad'>${esc(p.text)}${p.code ? ` <span class='muted'>(${esc(p.code)})</span>` : ""}</li>`),
    ...card.flags.map((f) => `<li>${esc(f)}</li>`),
    ...card.findings.map((f) => `<li>${esc(f.code)}: ${esc(f.problem)}</li>`),
  ];
  return items.length ? `<div class='k'>What hurts here</div><ul>${items.join("")}</ul>` : "";
}

function storyHtml(story) {
  return story.map(({ label, text }) => `<div class='k'>${esc(label)}</div><div>${esc(text)}</div>`).join("");
}

function notWalkedHtml(card) {
  const why = card.noWalks ? "The robot never sends a real request on the live site." : "This step was not part of this run.";
  return `<div class='k'>Not walked</div><div class='sub'>${why}</div>`;
}

function cardHtml(card) {
  const body = card.walked ? costHtml(card) : notWalkedHtml(card);
  const trace = card.trace ? `<div class='sub'>Trace: ${esc(card.trace)}</div>` : "";
  return `<div class='stage'><div class='k' style='margin-top:0'>Step ${card.n}</div><div style='font-weight:600'>${esc(card.label)}</div>${trace}${storyHtml(card.story)}${countHtml(card.observations)}${body}${hurtsHtml(card)}</div>`;
}

function arrowHtml(after) {
  const text = after.left === null ? `Cannot say how many left.<br>${esc(after.why)}` : `<b>${after.left}% left</b>${esc(after.why)}`;
  return `<div class='arrow'><div class='ar'>&rarr;</div>${text}</div>`;
}

function stripHtml(steps) {
  const parts = steps.flatMap((card) => (card.after ? [cardHtml(card), arrowHtml(card.after)] : [cardHtml(card)]));
  return `<div class='strip'>${parts.join("\n")}</div>`;
}

module.exports = { stripHtml };
