// The words a window says, without the site's chrome: lines on every window of the walk, and the names of controls.
// The journey page and window-diff.js both read windows this way.
const labelOf = (w) => w.window || `screen-${w.n}`;

function sayLines(windows) {
  const all = windows.map((w) => w.text.split("\n"));
  const common = windows.length < 2 ? [] : all.reduce((a, b) => a.filter((line) => b.includes(line)));
  return new Map(windows.map((w, i) => {
    const names = new Set((w.controls || []).flatMap((c) => [c.name, c.label]));
    return [w, all[i].filter((line) => !common.includes(line) && !names.has(line))];
  }));
}

module.exports = { labelOf, sayLines };
