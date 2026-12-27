---
name: improve-ui
description: "Use when asked to review, audit, critique, or \"suggest ways to improve\" a page, a funnel, or a site, or when a page \"is not converting\". Reads the repo's saved funnel map, pulls the visitor data per stage and per page, walks the stage window by window as each visitor type, walks public rivals or checks signed-in app fixtures, reads every window, runs the method steps and six lenses, ranks the suggestions on one funnel board, and writes the evidence hand-off for the conversion decision. Read-only on product source. Hands the picked problems to `design` for mockups."
license: MIT
compatibility: "Requires Node.js 22.12+, Chromium, and jq for review evidence."
metadata:
  author: "David Ancor"
  version: "0.15.0"
---

# improve-ui

Read the [customer effort rules](references/customer-effort.md) before judging or changing the interface. Own the inventory, site checks and decisions. A direct signed-in call still requires the app evidence gate before ranking.

Use the plugin root two levels above this skill directory as `FRONT_END_ROOT`. For a copied skill, resolve the retained release checkout. Before any review command, run `node "$FRONT_END_ROOT/scripts/verify-release.js" "$FRONT_END_ROOT" "<absolute loaded SKILL.md>"`. Use the approved manifest for managed installations. Stop on a mismatch. Run commands from the project under review.

One review of one funnel. The data says where it hurts. The walk shows why, one window at a time. Public rivals show what else is possible. Signed-in app fixtures prove whether the task works. Every suggestion ties to one stage, one window, and one number.

## Signed-in apps

For `surface: "app"`, use the [app evidence gate](../product-ux/references/app-evidence.md) in place of steps 1 through 5.
Continue at step 6 with the verified app windows. Use the same visitor pass, six lenses, ranking, board, and handoff.
Apply the built-in layout lens to every app window. Use the project's design guide for its tokens and interaction states.

## Steps

1. **Pick the funnel.** Resolve the brand with the `brand` skill. It hands over the saved map. A repo with no map gets its map first: run the `funnels` skill and stop until the user approves it. Take the funnel the user named. For a page URL, take the funnel with that page in a stage's `paths`. With neither, take the `main` funnel. The hand-over also names the guide, `design_md` and `tokens_css`. Read both before the walk. A finding about a size, color, radius, or motion names the token the fix should use, and a value the guide does not define is listed as drift from the brand. A brand with no guide gets that said in the report, with `kit` as the next step. No guide never skips a lens rule that compares with the brand. That rule compares with the rivals, then with its designer value, from the evidence the runner records, such as `page.tokens`, `page.body_background`, the dark shot, and the page source. Its finding says "no brand tokens".
2. **Pull the data.** Follow `../funnels/sources/README.md`. Write the numbers for each stage into `<run-dir>/stage-data.json`. When a run of the same day already holds a `stage-data.json` for these stages, copy it and skip the pull. When no source has data, write `{"funnels": {}}` to `stage-data.json`, so the handoff check finds the file and the review says "no visitor data".

3. **Choose the stage.** A stage the user named wins. Else the stage with the largest drop-off, when `stage-data.json` holds one. Else the stage with the most effort in the saved baselines. Say which rule chose it. When the user names a page, take every stage with that page in its `paths` and walk them in one run.
4. **Walk it.** Run the saved experiences of that stage, one per visitor type. Each sets `visitor`, and each step that opens a new screen sets `window`, a short name such as `dose` or `result`. Where a visitor type has no walk, write one with `status` set to `proposed`, by the rules in the `funnels` skill. The runner records every window in the ledger.

```bash
node "${FRONT_END_ROOT}/scripts/experience.js" "<funnel.json>" --stage "<stage id>" --base "<url>" --repo "<repo>" --out "<repo>/.verify/front-end" --sweep
```

`--sweep` taps every link and button on the page and writes `<run-dir>/sweep.json`. The runner takes one `--stage` or none. For a page with several stages, leave `--stage` out.

5. **Walk the rivals.** Follow `references`, section "Walk the rivals". Each rival runs as the same visitors, with the same window names, into `<run-dir>/rivals/`.
6. **Read every window.** Read [visitor.md](visitor.md) and run it on every window, ours and the rivals', before any lens. It writes the visitor's question per window to `windows.json`, and findings by body: `hands`, `eyes`, `brain`. Write them in the shape below.
7. **Find the problems.** Write the five method outputs under `<run-dir>/methods/`. For public reviews, load `better-layout` and follow it before the lenses. That load is required. Then read the six lenses in [lenses/](lenses/) against the run folder and apply their rules. The layout lens `lenses/layout.md` is required on every window. Look at the screenshots, do not only read the numbers. The ledger is large. Never read it whole. Pull the fields a lens names with `jq` or a short script. The five outputs:
   - the error table: one row per input and bad value, by the four checks in `lenses/errors.md`. Method `error-handling-ux`
   - the state diagram: states, events, and transitions of each stateful control. Method `state-machine`. Two checks run on every diagram, one finding each, body `brain`:
     - No impossible state. Two states that cannot both hold, such as loading and error at once, must never show together. Open the step `screenshot` taken after the page settles and look for a busy cue and an error in one frame. Search the page source for two flags that can both be true, where one `status` value could not. Cite the shot, and the file when the source shows the flags.
     - Every state has a way out. For each state, name the event that leaves it and the control, from the window `controls`, that fires it. `controls` lists the first screen only, so open `full_shot` before you call a control missing. An error with no retry, edit, or back control is a finding. So is a result with no next step. The runner stops at 1.5 s, so a busy cue still up then is "not seen to end", never "stuck". The exit from a whole window belongs to `brain.md`, "User control", and a window with no decline to `visitor.md`, step 7. List a dead end once.
   - the plain-words count, by step 6 of `visitor.md`. Method `ux-writing`
   - the micro-interaction spec per input: trigger, rules, feedback, loops, plus duration and easing and accessibility as `lenses/feedback.md` asks. Method `micro-interaction-spec`
   - the layout checklist: one table per window, by `lenses/layout.md`. Method `heuristic-evaluation`

   A method that cannot run says why in one line. Write every finding in the shape below.
8. **Suggest.** Before ranking, complete the [decision records](references/decisions.md) for each visit and verify coverage. Bind each final code to one exact proposal. Read [rank.md](rank.md). It orders the findings, gives each a code, and saves them to `<run-dir>/findings.json`. Check that file before the board is built:

```bash
node "${FRONT_END_ROOT}/scripts/check-findings.js" "<run-dir>/findings.json"
```

It prints one JSON line, `{ok, count, problems}`, and exits 2 when the file is not valid. Fix every problem it lists, then run it again until it exits 0. Then build the funnel board:

```bash
node "${FRONT_END_ROOT}/scripts/map-page.js" "<run-dir>" --funnels "<funnels dir>" --customer "<funnels dir>/customer.json" --findings "<run-dir>/findings.json" --headline "<the top finding in one sentence>" --open
```

Omit `--open` for headless runs. It writes `board.html`, the journey page with the findings on it, and prints its file URL. Ask one line: answer with the codes to fix.

9. **Save.** On the user's word, save the approved experiences and the new baselines, by "The save" in the `funnels` skill.
10. **Hand off.** Write `<run-dir>/handoff.json` for the conversion decision: `{ "schema_version", "brand", "brand_pack", "funnel", "funnel_file", "stage", "run_dir", "stage_data": "stage-data.json", "ledgers": [our ledger and each rival ledger], "windows": "windows.json", "findings": "findings.json", "picked" }`. `schema_version` is `1`. `brand_pack` is the absolute path of the brand pack file the `brand` skill resolved. `funnel_file` is the absolute path of the funnel file this run walked. `picked` is the list of codes the user picked at step 8, such as `["F1", "F3"]`, and is empty when none was picked. `run_dir`, `brand_pack`, and `funnel_file` are absolute. Every other path is relative to `run_dir`. Then check the file and fix every problem it lists:

```bash
node "${FRONT_END_ROOT}/scripts/check-handoff.js" "<run-dir>/handoff.json"
```

It prints one JSON line, `{ok, count, problems}`, and exits 2 when the file is not valid. The review ends at `handoff.json`. Give its path to the user or to the conversion-review workflow they configured.
11. **Design.** Validate the handoff first. Only implement eligible changes with explicit authorization. Hand the picked findings to the `design` skill, section "An existing page". Mobbin comes in there, for the picked problems only. When the user asks for a build plan, write one per pick with [references/plan-template.md](references/plan-template.md), under `design-plans/` in the repo.

## A finding

```json
{
  "funnel": "calculator",
  "stage": "lead-click",
  "lens": "effort",
  "body": "hands",
  "window": "result",
  "method": "heuristic-evaluation: 7 flexibility and efficiency",
  "problem": "The lead button sits 1.8 screens down on a phone",
  "evidence": [
    { "kind": "measured", "what": "ledger: estimate-to-request, phone dark, step s2, scroll_px 1,440, 1.8 screens" },
    { "kind": "measured", "what": "stage-data: lead-click, 7 events, synthetic fixture, 2026-01-01 to 2026-01-07" }
  ],
  "fix": "Put a lead line and button directly under the result",
  "file": "src/components/ShippingEstimate.tsx"
}
```

- `funnel` and `stage` place the finding in one row of the board. `window` places it on one screen of the window-by-window table. Leave it out for a finding that spans the page.
- `lens` is a lens file name, or `visitor` for a finding from the window pass.
- `body` is `hands`, `eyes`, or `brain`: the visitor's body the finding hurts. `method` names the method and the rule, in one string. For `heuristic-evaluation` the rule is one of Nielsen's ten, from the list in `rank.md`, section "The method words".
- `map-page.js --findings` exits 2 on a finding with no `body` or `method`.
- `kind` is `measured`, `inferred`, or `reference`. A finding needs at least one `measured` line or one screenshot.
- `what` names the file and the field, so a reader can open it.
- `fix` is one change. `file` is the source file the fix would touch, found by reading the code. Leave it out when you could not find it.
- Optional traceability fields `story_ids`, `use_case_ids`, `tr_ids`, `operation_id`, and `ui_hook` link a finding back to an interface contract and verification pack. When `handoff.json` lists `interface_contracts` or `verification_pack`, `check-handoff.js` verifies those IDs exist in the linked files.
- `rank.md` adds the code, the bucket, the severity, the impact, the effort, and the skill.

## The report

The funnel board is the report. Under it, in chat, write five lines at most:

- the funnel and the stage, and the rule that chose the stage
- the top three findings by code
- what was proposed for saving
- each skill and method as `ran: steps` or `loaded, not run: reason`
- what you could not verify

## Rules

- Product source is read-only. Writable: the verify skill folder and `<repo>/.verify/front-end/`.
- A finding with no evidence is deleted, not softened.
- A finding that hurts none of the three bodies is deleted.
- Accessibility findings are in. The ledger holds the axe results and the tab order.
- No limit on the number of findings. The board leads with the top five.
- Public rivals are walked before any pick, at step 5. Mobbin screens come in `design`, for the picked problems only.
- Start signed-in reviews with `product-ux`. Public reviews enter here directly.
