# Prove the app task before scoring

Resolve the brand pack, customer, and approved funnel through `brand` and the project verification skill.
Read its design guide, feature map, linked behavior records, Stories, use cases, interface contract, and verification pack to confirm actual postconditions before running visual checks.
If the map is missing, draft it through `funnels` and wait for approval before producing a scored handoff.
Select the stage by the requested goal. Keep the actor, workspace, object, and version tied to the chosen fixture.
Report related tasks separately when their identities cannot be matched.

## Requirements-first task-complete walks

Derive signed-in walks from upstream use cases, behavior records, Stories, and API mutations (`POST`, `PUT`, `PATCH`, `DELETE`) declared in the interface contract and verification pack.
Save experiences beside the verification skill's funnels. When the verification skill already holds seeded `funnels/`, four-state `experiences/`, and `signed-in-review.md` generated from an interface contract and verification pack, preserve their `trace` fields and bind runtime storage state and fixture controls instead of rewriting the wire handles. Mark new walks proposed until approved.

Set `coverage_type` explicitly on every signed-in walk and record only exercised IDs in `trace` (`story_ids`, `use_case_ids`, `tr_ids`, `operation_ids`, `ui_hooks`):

| `coverage_type` | When to use | Required proof |
| --- | --- | --- |
| `task_complete` | Any route backed by `POST`, `PUT`, `PATCH`, or `DELETE` operations, or any multi-step member job | At least one mutating action (`click`, `type`, or `select`, never `press` alone), `"allow_submit": true` when submitting a real form, a post-action `reload`, and a passing post-reload `expect` step proving saved state. Zero failed or drifted `expect` rows are allowed, even when `status` is `"proposed"`. |
| `render_only` | Read-only `GET` views and non-populated states (`-empty`, `-loading`, `-recoverable-error`) | State assertion and visible exit. Must never claim write `operation_ids` in `trace`. |
| `blocked_by_product_defect` | A required member job fails or stops on a real product bug | Do not weaken assertions to force a pass. Keep the failing step or early `walk.error`, link the walk's `use_case_ids` and `tr_ids`, and record a matching severity 3 or 4 finding in `findings.json` with a `defect_tag`. |

Use one of these `defect_tag` values on every blocked or functional failure finding:

- `missing_ui_entry`: no visible entry control exists to start the required task.
- `hidden_control`: the control exists in the DOM or behind an undiscoverable trigger but is not reachable by a normal member flow.
- `misrouted_action`: clicking or submitting routes to the wrong page, wrong object, or wrong handler.
- `unexplained_block`: a `Blocked`, `Held`, `Refused`, or `Error` state omits the concrete reason or omits a working recovery control.
- `cross_surface_mismatch`: counts, connected accounts, labels, or object identities disagree across views.
- `slow_route_tti`: signed-in route readiness exceeds 3,000 ms (`slow_tti: true`) on a non-loading state.
- `tenant_hygiene_leak`: outbound metadata, visible labels, or links expose another tenant, stale workspace, or internal fixture artifact.

## Four states and mixed-state loopback fixtures

Use the project's disposable local setup and synthetic data. Use local doubles for provider calls and deny external requests.
Seed realistic mixed-state fixtures instead of clean single-record happy paths. Include competing channels, waiting drafts alongside create-new attempts, blocked loops, expired approvals, refused runs, and past-due calendar items whenever those states exist in the product domain.
Use the same goal and a common name stem with exactly these four state suffixes for each task.

| Suffix | Fixture and proof |
| --- | --- |
| `-empty` | Seed no eligible items. Show the next action. Use `coverage_type: "render_only"` with no write `operation_ids`. |
| `-loading` | Hold the response, capture the pending marker, then release once. Assert settlement and no duplicate submission. Exempt from `slow_tti`. |
| `-populated` | Seed realistic mixed-state entities. Act with mutating steps (`click`, `type`, `select`), set `"allow_submit": true` for form submission, reload, and assert the saved identity and outcome. |
| `-recoverable-error` | Fail once. Check the visible reason, safe input retention, and recovery control, then retry once and verify recovery. Count zero task completions for this fixture. |

## Loopback runner and authentication boundary

Use Playwright storage-state JSON with `cookies`, `origins`, and a top-level `origin` set to the exact loopback origin.
Use a separate file for each fixture as needed. Pass the same origin as `--base`.
`experience.js` and `auth.js` are strictly loopback-only and reject non-loopback origins.
The expected selector must identify the intended workspace and actor. Assert the state and outcome in the walk itself.

```sh
node "${FRONT_END_ROOT}/scripts/experience.js" "<state experience.json>" --base "<origin>" --repo "<repo>" --out "<run evidence>" --driver "<driver>" --sizes phone,desktop --themes dark --app --storage-state "<file>" --expect-selector "<css>" --expect-path "<pathname>"
```

When the task moves between pages, list each one: `--expect-path "/orders,/orders/42"`. The walk may stop only on a listed page.
Name the exact object in the address, and choose a selector that shows on every listed page at both sizes, such as the workspace name.

Require state restoration before capture. Check origin, pathname, and workspace on protected pages, including secondary tabs.
Reject invalid, foreign, expired, or unsupported state. Stop on any sign-in redirect, missing assertion, or failed state exit.
Keep storage state and raw identities out of evidence. Save a redacted failure reason and withhold scoring and handoff.
Use the named experiences only. Omit broad control sweeps and rival walks.
Retain all four original ledgers under the same review folder. For the board and comparison, write one review `ledger.json`.
Use the original driver and combined experience rows. Rebase artifact paths to the review folder and preserve each recorded assertion, `trace`, `coverage_type`, and `tti_ms`.
Give each state distinct window names and map them to the selected stage.
Use all four approved experiences as the comparator's expected directory.

## User-authorized live logged-in Chrome complement

Loopback fixture runs remain the primary automated gate because `experience.js` and `auth.js` stay strictly loopback-only.
When the user explicitly authorizes a live logged-in Chrome review of a staging or production workspace to complement the loopback suite:

1. Drive the authorized browser session directly and save redacted local screenshots, DOM snapshots, or notes inside `<run-dir>`.
2. Keep session tokens, cookies, credentials, and raw private customer data out of every saved file.
3. Add each verified live defect to the same `<run-dir>/findings.json` with `"source": "live"`, a concrete `defect_tag` where applicable, upstream traceability IDs when matched, and evidence lines pointing to the local files inside `<run-dir>`.
4. Loopback findings default to `"source": "loopback"`. Live findings validate through their local evidence files in `run_dir` without requiring loopback inventory anchors, and merge alongside loopback findings on `board.html` and in `handoff.json`.

## Cross-surface invariants and 3-second TTI

Check these invariants on every signed-in task review before scoring visual polish:

- **Matching counts across views.** Badge counts, summary cards, tab counters, list lengths, and detail headers must agree for the same filter and workspace.
- **Connected-account availability.** Every route that publishes, syncs, or reads from a connected channel must reflect the same connection status shown in settings and connections views.
- **Valid in-page links.** Every link, breadcrumb, card click target, and row action in the flow must land on an existing route for the intended object.
- **1-to-1 entity naming.** One object keeps one name across list rows, cards, detail drawers, toast notices, and breadcrumbs.
- **Clean outbound metadata.** Shared links, preview payloads, workspace labels, and outbound headers must contain zero leaked tenant names, stale IDs, or internal fixture strings (`tenant_hygiene_leak`).
- **Mandatory reason and recovery control.** Every `Blocked`, `Held`, `Refused`, and `Error` state must display a concrete reason and a working recovery control (`unexplained_block`). Test the recovery control to prove it unblocks or retries the task.
- **3-second route TTI.** Measure signed-in route readiness (`tti_ms`) after navigation until the workspace marker and initial route content settle, separate from auth timeout and screenshot capture duration. Any non-loading route over 3,000 ms sets `slow_tti: true` and requires a `slow_route_tti` finding. Explicit `-loading` fixture states are exempt from `slow_tti`.

## Visual and interaction checks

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

## Failure-first board and handoff validation

Read [stage data](../../funnels/sources/README.md#the-file) and the [file adapter](../../funnels/sources/file.md).
Use owner-supplied outcome data for the selected task. Continue with unknown loss when equivalent inputs are unavailable.
Pass `--app` and `--verification-pack "<verification-pack.json>"` (or ensure sibling `handoff.json` lists `verification_pack`) to `map-page.js` and omit `--open`. For numeric loss, also pass `--cohort-evidence "<trusted aggregate file>"`.
The board deduplicates walks across viewports and themes to report `task_complete / total_use_cases` and passive populated walk counts, and renders **Requirements and task failures** above visual polish.

At [improve-ui step 10](../../improve-ui/SKILL.md#steps), validate the signed-in handoff in app mode.
For numeric loss, use the same trusted aggregate file as the board.

```sh
node "${FRONT_END_ROOT}/scripts/check-handoff.js" "<run-dir>/handoff.json" --app --cohort-evidence "<trusted aggregate file>"
```

For unknown loss, keep `--app` and omit `--cohort-evidence`. Stop on any validator failure.
Finish the evidence gate before opening step 6 of [improve-ui](../../improve-ui/SKILL.md#steps).
