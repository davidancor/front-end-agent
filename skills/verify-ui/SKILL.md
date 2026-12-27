---
name: verify-ui
description: "Use after any change to a page or component and before saying it is done, when asked to \"verify\", \"prove it\", \"screenshot it\", or \"does it render\", and as the last step of every front-end skill."
license: MIT
compatibility: "Requires Node.js 22.12+ and Chromium."
metadata:
  author: "David Ancor"
  version: "0.14.0"
---

# verify-ui

Read the [customer effort rules](../improve-ui/references/customer-effort.md) before judging or changing the interface. Repeat the task and compare outcomes and effort. Verify every retained action and essential message remains accessible.

Use the plugin root two levels above this skill directory as `FRONT_END_ROOT`. For a copied skill, resolve the retained release checkout. Before any review command, run `node "$FRONT_END_ROOT/scripts/verify-release.js" "$FRONT_END_ROOT" "<absolute loaded SKILL.md>"`. Use the approved manifest for managed installations. Stop on a mismatch. Run commands from the project under review.

A page is done when a dark 2x screenshot and one DOM assertion are saved in the repo. "It compiles" and "serves 200" are not proof. The script is `node "${FRONT_END_ROOT}/scripts/shot.js"`. Run it with no arguments for usage.

## Steps

1. Resolve the brand with the `brand` skill. You need `repo`, the verify skill folder, and how to start the app.
2. When the repo has a verify skill, run it on the changed feature first. It drives the app the way a user does and keeps the repo's feature map honest. When the repo has none, use the setup in the `funnels` skill to save one before continuing. Do not skip to the screenshot.
3. Make sure the app is up, the way the verify skill's Launch section says. Never start a second server on a port that section does not name, and never drive a server this run did not start.
4. Run the saved experiences for the changed page again:

```bash
node "${FRONT_END_ROOT}/scripts/experience.js" "<verify skill>/experiences" --base "<url>" --repo "<repo>" --out "<repo>/.verify/front-end"
```

Add `--app` for signed-in tasks. Exit 1 means an approved expectation drifted, a total went over its baseline, or in `--app` strict mode a proposed issue or axe violation was recorded. The page is not done. Fix the page, or ask the user for a ruling when the expectation is what changed. A repo with no saved experiences skips this step and says so.

   Then compare the windows with the review run the fix came from:

```bash
node "${FRONT_END_ROOT}/scripts/window-diff.js" "<review run-dir>" "<this run-dir>" --expected "<approved experiences>"
```

   Follow the [verified outcome requirements](evidence.md). Add `--app` for signed-in tasks. Exit 2 means evidence failed. Exit 1 means clicks, keys, scrolling or total steps increased. The page is not done. Report each picked window's first line before and after, and whether it now answers the question in the review's `windows.json`.
   Read each row whose `changed` is `control moved` or `control left the screen`. Name the control and its old and new place. A moved control does not make the diff exit 1. Exit 1 stays on cost, the line above. The primary control is the one the walk taps to leave the window. An approved move still needs a cue in the page: a pointer, a notice, or a toggle back.
5. Pick a selector that proves the change: the new heading's text, the component's `data-component` attribute, the button label. Never `body`.
6. Capture at 1280, then at 375:

```bash
node "${FRONT_END_ROOT}/scripts/shot.js" "<url>" "<repo>/.verify/front-end/<YYYY-MM-DD>/<slug>-1280-dark.png" --selector "<selector>" --regex "<expected text>"
node "${FRONT_END_ROOT}/scripts/shot.js" "<url>" "<repo>/.verify/front-end/<YYYY-MM-DD>/<slug>-375-dark.png" --width 375 --selector "<selector>" --regex "<expected text>"
```

   When the change renders text, also run the two cases in "Text cases" below.
7. Read the JSON line the script prints. `ok: false` means not done. Fix the page, run again. Exit code 2 means the script itself failed, read the error.
8. Append one line per capture to `<repo>/.verify/front-end/<date>/log.md`: time, url, selector, regex, found, ok, png path.
9. Show the user one page with the screenshots side by side, built with `scripts/pick-page.py --prompt "ship or fix"`, opened in Chrome.
10. Before reporting completion, open the screenshots and confirm the DOM assertion passed in both viewports.

## Signed-in app replay

For an app review, use the project guide and [app evidence gate](../product-ux/references/app-evidence.md).
Use that gate and the commands below for the walk comparison and capture in steps 4 and 6.
Replay the same task, fixture states, driver, viewport dimensions, and theme.
Use the same origin and workspace proof before every protected screenshot.

```sh
node "${FRONT_END_ROOT}/scripts/experience.js" "<state experience.json>" --base "<origin>" --repo "<repo>" --out "<run evidence>" --driver "<driver>" --sizes phone,desktop --themes dark --app --storage-state "<file>" --expect-selector "<css>" --expect-path "<pathname>"
node "${FRONT_END_ROOT}/scripts/shot.js" "<url>" "<out.png>" --width 375 --storage-state "<file>" --expect-selector "<css>" --expect-path "<pathname>" --selector "<assertion selector>" --regex "<expected text>"
node "${FRONT_END_ROOT}/scripts/window-diff.js" "<before>" "<after>" --app --expected "<experiences directory>"
```

Capture both 1280 and 375 at dark 2x. The expected directory lists all four state experiences for this task.
Reject missing, duplicate, failed, or drifted pairs, and increases in any independent cost.
Match saved outcomes and state exits before accepting any cost comparison.
For headless proof, save the comparison page and inspect it locally with a headless browser. Keep the screenshot assertions.

## Static HTML

For a file on disk, serve its folder first, then capture, then stop the server:

```bash
python3 -m http.server 8787 --bind 127.0.0.1 --directory "<folder>" &
node "${FRONT_END_ROOT}/scripts/shot.js" http://127.0.0.1:8787/<file>.html <out.png> --selector "<selector>" --regex "<expected>"
pkill -f "http.server 8787"
```

## Text cases

Run both when the change renders text. Neither needs a new script.

- Long text. The changed component may show text the page does not author, such as user input, CMS copy, or API data. If so, capture it again at 375 with the longest real value from the app's data in place. Use the component's own selector. Use the first words of that value, escaped, as `--regex`. Clipped or overflowing text is a finding for the eyes. A cut-off label on a control also hurts the hands and the brain, because the visitor cannot read what the tap does.
- When the kit has a spec sheet, `<kit>/specs/<component>.md`, compare the longest value with its character limit. A string past the limit must truncate or wrap the way the sheet says.
- With no real long value in the data, run `break` on the component. Its content length axis holds this case. Link its page in the log line.
- Text size. Read the CSS of each changed element. A font size in `px`, or a fixed `height` on a box that holds text, does not follow the browser's default text size. List each with its file and line. Each hurts the eyes, and the hands when the box is a control. The runner has no text size pass yet, so write `text size: source read, not rendered` in the log line.

## Design rules check

When the repo has the design code checks that `/zero-slop-design:enforce-design` installs, run them on the changed files before the screenshots. A colour, size, font, or effect that `DESIGN.md` does not allow means not done. When the brand has a `DESIGN.md` and the repo has no such checks, say so in one line and name `/zero-slop-design:enforce-design` as the way to add them. Do not install them during a verify.

## Rules

- Evidence lives in the target repo, never in the plugin folder.
- One assertion per screenshot. A screenshot without an assertion proves nothing.
- Light theme is a second pass with `--theme light`, after dark passes.
