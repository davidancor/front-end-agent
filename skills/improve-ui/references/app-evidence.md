# Prove the app task before scoring

Resolve the brand pack, customer, and approved funnel through `brand` and the project verification skill.
Read its design guide and feature map. Follow references to the behavior record and guide for actual postconditions.
If the map is missing, draft it through `funnels` and wait for approval before producing a scored handoff.
Select the stage by the requested goal. Keep the actor, workspace, object, and version tied to the chosen fixture.
Report related tasks separately when their identities cannot be matched.

Use the project's disposable local setup and synthetic data. Use local doubles for provider calls and deny external requests.
Save experiences beside the verification skill's funnels. When the verification skill already holds seeded `funnels/`, four-state `experiences/`, and `signed-in-review.md` generated from an interface contract and verification pack, preserve their `trace` fields and bind runtime storage state and fixture controls instead of rewriting the wire handles. Mark new walks proposed until approved.
Use the same goal and a common name stem with exactly these four state suffixes for each task.

| Suffix | Fixture and proof |
| --- | --- |
| `-empty` | Seed no eligible items. Show the next action. |
| `-loading` | Hold the response, capture the pending marker, then release once. Assert settlement and no duplicate submission. |
| `-populated` | Seed a known entity. Act and reopen the result after reload. Match the saved identity and outcome. |
| `-recoverable-error` | Fail once. Check the message and safe input retention, then retry once and verify recovery. |

A recoverable error can pass its state check. Count zero task completions for that fixture.

Use Playwright storage-state JSON with `cookies`, `origins`, and a top-level `origin` set to the exact loopback origin.
Use a separate file for each fixture as needed. Pass the same origin as `--base`.
The expected selector must identify the intended workspace and actor. Assert the state and outcome in the walk itself.

```sh
node "${FRONT_END_ROOT}/scripts/experience.js" "<state experience.json>" --base "<origin>" --repo "<repo>" --out "<run evidence>" --driver "<driver>" --sizes phone,desktop --themes dark --storage-state "<file>" --expect-selector "<css>" --expect-path "<pathname>"
```

When the task moves between pages, list each one: `--expect-path "/orders,/orders/42"`. The walk may stop only on a listed page.
Name the exact object in the address, and choose a selector that shows on every listed page at both sizes, such as the workspace name.

Require state restoration before capture. Check origin, pathname, and workspace on protected pages, including secondary tabs.
Reject invalid, foreign, expired, or unsupported state. Stop on any sign-in redirect, missing assertion, or failed state exit.
Keep storage state and raw identities out of evidence. Save a redacted failure reason and withhold scoring and handoff.
Use the named experiences only. Omit broad control sweeps and rival walks.
Retain all four original ledgers under the same review folder. For the board and comparison, write one review `ledger.json`.
Use the original driver and combined experience rows. Rebase artifact paths to the review folder and preserve each recorded assertion.
Give each state distinct window names and map them to the selected stage.
Use all four approved experiences as the comparator's expected directory.

Run at 1280 and 375 CSS pixels, using matched heights and dark 2x captures.
Record first paint and a separate 8 CSS pixel landing blur. A reviewer names the single dominant action.
Check grayscale, contrast, keyboard focus, and visible state exits.
Record steps, clicks, keys, and `scroll_px` independently. Use saved `scroll_screens` budgets.
Check press feedback within 100 ms, `busy_at_400` during slower responses, and protection against duplicate submissions.
Check layout-matched skeletons for 1 to 10 seconds. Check real progress and safe cancellation where supported beyond 10 seconds.
Check blur validation, linked errors, safe input retention, undo where reversible, and confirmation for money, deletion, and sharing.
Check zero, one, typical, and tenfold item counts, a 60-character unbroken label, and focus and layout after retry.
Use the project's design tokens. Specify hover, focus, pressed, selected, disabled, and outcome transitions for proposed changes.
Consider prefill and progressive disclosure when the task evidence supports them.

Read [stage data](../../funnels/sources/README.md#the-file) and the [file adapter](../../funnels/sources/file.md).
Use owner-supplied outcome data for the selected task. Continue with unknown loss when equivalent inputs are unavailable.
Pass `--app` to the board and omit `--open`. For numeric loss, also pass `--cohort-evidence "<trusted aggregate file>"`.
At [improve-ui step 10](../SKILL.md#steps), validate the signed-in handoff in app mode.
For numeric loss, use the same trusted aggregate file as the board.

```sh
node "${FRONT_END_ROOT}/scripts/check-handoff.js" "<run-dir>/handoff.json" --app --cohort-evidence "<trusted aggregate file>"
```

For unknown loss, keep `--app` and omit `--cohort-evidence`. Stop on any validator failure.
Finish the evidence gate before opening step 6 of [improve-ui](../SKILL.md#steps).
