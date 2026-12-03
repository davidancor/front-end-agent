// One walk under its journey: the phone screens in order, the table of what should happen, and the desktop screens folded away.
const { esc, table } = require("./html");

function shotHtml(shot, number, wide) {
  const label = number ? `<b>${number}</b>` : "";
  return `<div class='shot${wide ? " wide" : ""}'><a href='${esc(shot.src)}' target='_blank'><img src='${esc(shot.src)}' alt='${esc(shot.caption)}'></a><p>${label}${esc(shot.caption)}</p></div>`;
}

function filmHtml(shots, wide) {
  return `<div class='film'>${shots.map((s, i) => shotHtml(s, wide ? 0 : i + 1, wide)).join("")}</div>`;
}

function rowsHtml(rows) {
  const cells = rows.map((r) => (r.ok
    ? [esc(r.should), "<span class='good'>It does.</span>", "<span class='good'>OK</span>"]
    : [esc(r.should), `<span class='bad'>${esc(r.today)}</span>`, `<span class='bad'>Problem ${esc(r.code)}</span>`]));
  return rows.length ? table(["What should happen", "What happens today", ""], cells) : "";
}

function failureHtml(failure) {
  const shot = failure.screenshot ? shotHtml({ src: failure.screenshot, caption: "Where it stopped." }, 0, false) : "";
  return `<p class='bad'>This walk stopped at step ${esc(failure.step)}: ${esc(failure.message)}</p>${shot}`;
}

function walkHtml(walk) {
  const where = walk.size === "phone" ? "a phone" : "a desktop";
  const cost = walk.cost ? ` ${esc(walk.cost)}.` : "";
  const desktop = walk.desktopShots.length ? `<details><summary>The same walk on a desktop</summary>${filmHtml(walk.desktopShots, true)}</details>` : "";
  return `<div class='walk'><h3 style='margin-top:0'>Walk: ${esc(walk.goal)}</h3><div class='sub'>On ${where}.${cost}</div>${filmHtml(walk.shots, false)}${walk.failure ? failureHtml(walk.failure) : ""}${rowsHtml(walk.rows)}${desktop}</div>`;
}

module.exports = { walkHtml };
