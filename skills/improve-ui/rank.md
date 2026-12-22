# rank

This runs after the visitor pass and the six lenses. It turns their findings into one ordered list and the funnel board. It is the only place that names the skill for a fix.

Read [decision evidence](references/decisions.md).
Run `node scripts/check-findings.js --before-ranking <run-dir>` before assigning finding codes.
Complete the inventory and evidence checks before ordering proposals.

## For each finding, add

| Field | Rule |
|---|---|
| `code` | `F1`, `F2`, and so on, in final order. A code never changes once the user has seen it |
| `bucket` | One of: `critical issue`, `conversion barrier`, `ux problem`, `performance concern`, `recommendation` |
| `severity` | 0 not a problem, 1 cosmetic, 2 minor, 3 major, 4 blocks the goal |
| `impact` | The visitors it touches: the stage's count from `stage-data.json`, with its unit. With no data, write "no visitor data" |
| `effort` | `S` one file and no new state, `M` a few files, `L` a new component or a new flow |
| `skill` | The plugin skill that holds the rules for the fix, from the table below |
| `body` | Set by the finder, required. One of `hands`, `eyes`, `brain`. Rank checks it is there. `map-page.js --findings` exits 2 when it is missing |
| `method` | Set by the finder, required. The method file and the exact rule, in one string. Rank checks it is there. A method that could not run is named in the report |
| `guard` | Set only when the pressure gate replaced a fix. The pressure the first fix used, in a few words |

## The method words

A `method` string starts with the name of the method the rule comes from, such as `laws-of-ux`, `state-machine`, or `error-handling-ux`, then a colon and the rule. A `heuristic-evaluation` finding names one of Nielsen's ten heuristics after the colon, with the number first, as in `heuristic-evaluation: 7 flexibility and efficiency`:

1. visibility of system status
2. match with the real world
3. user control and freedom
4. consistency and standards
5. error prevention
6. recognition over recall
7. flexibility and efficiency
8. aesthetic and minimalist design
9. error recovery
10. help and documentation

The list is for `heuristic-evaluation` findings only. Every other method keeps its own words. A finding that fits none of the ten carries the method of the rule it does come from, never `heuristic-evaluation`.

## Order

1. Anything that shows a wrong or unsafe result, breaks a brand rule, or works against the visitor. That includes a box that arrives ticked and each tell in the Pressure step of `visitor.md`.
2. Then by severity, highest first.
3. Then by visitors touched, highest first. Compare only counts with the same unit and period.
4. Then by effort, smallest first.

Merge two findings with one root cause into one, and keep both evidence lines.

## Which skill takes the fix

| The finding is about | Skill |
|---|---|
| Tap size, keyboard type, focus, tab order, a name for a chart, an axe violation | `better-accessibility` |
| Text size, line length, type scale | `better-typography` |
| The first screen, grouping, spacing, what sits where | `better-layout` |
| Contrast, color, the two themes | `better-colors` |
| A label, a button text, an error message | `better-writing` |
| A press, a transition, a loading state | `make-interfaces-feel-better` |
| Transform origin, easing, a shared element moving between screens, object constancy, toast stacking, a scrim, a drag lift (`gesture-patterns: drag elevation`), a preview before commit (feedforward) | `better-ui` for the surface and depth, `make-interfaces-feel-better` for the motion timing |
| Scroll snap, other gestures, thresholds (`gesture-patterns: ...`) | `better-accessibility` for the control that replaces the gesture, `better-layout` for placement |
| Inline validation, a poka-yoke guard, an error message (`error-handling-ux: ...`) | `better-writing` for the words, `better-accessibility` for `aria-describedby` and focus |
| A component with many states | `break` |
| Two or three ways to solve one problem | `variant` |
| Radius, shadow, icon, small polish | `better-ui` |
| A box ticked on arrival | `improve-ui`, cite "Boxes that arrive ticked" in `visitor.md` |

Load the named skill before you write the fix. The finding cites one rule from it, by the skill name and the rule heading, in `fix`.

## Plain words

The plain-words rule lives in `visitor.md`, step 6. It also runs on every mockup and on build copy, not only on the page under review.

## The delight gate

Before building the board, check the top five against the visitor’s goal: does each one earn its place, does it tighten the core task, is a detail being sweated that the customer feels. Drop a suggestion that adds a control without removing effort.

## The pressure gate

A fix earns its place by lowering what the visitor pays or by showing what they need to decide. Test every fix, not only the top five.

Ask three questions of each `fix`:
1. Does it raise the taps, keys, or screens to decline, cancel, close, or go back? Compare `totals` with the walk it replaces.
2. Does it add a number, clock, or crowd claim with no source on the window or in `stage-data.json`?
3. Does it tick consent, an opt-in, a paid add-on, or auto-renew for the visitor? Taps saved do not excuse it.

On a yes, keep the problem and write the replacement. The replacement removes effort or adds plain information. Set `guard`. With no honest replacement, set `fix` to "none" and say so on the board.

## Budgets

- The run's totals are the `baseline`. They are saved at step 8.
- A `target` is written only for a finding the user picked: the totals the fix should reach.

## The menu question and other open ones

Answer "which menu type" from the ledger facts in the devices lens. Card sort results would change that answer, and no brand has any. Say so in one line on the board.

## Write

Save the ordered list to `<run-dir>/findings.json`.
Bind each proposed change to its exact finding code and fix in `decisions.json`.
Run `node scripts/check-findings.js <run-dir>/findings.json` before building the board.
The board shows the top five first, one row per stage, then the rest.
