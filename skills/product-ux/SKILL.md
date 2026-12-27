---
name: product-ux
description: "Review whether a signed-in member can finish a named task in a protected app workspace. Use for authenticated workflow reviews, such as verifying a connection, deciding a waiting version, or building a deck, and for the navigation across a whole signed-in app."
license: MIT
compatibility: "Requires Node.js 22.12+, Chromium, and a project verification skill with disposable local fixtures."
metadata:
  author: "David Ancor"
  version: "0.13.0"
---

# product-ux

Read the [customer effort rules](../improve-ui/references/customer-effort.md) and the [app evidence gate](references/app-evidence.md#prove-the-app-task-before-scoring) before judging or changing the interface. Identify the actor, task, route, and saved result. Prove that a signed-in member can finish the job across empty, loading, populated, and recoverable error states before running visual review lenses.

## Steps

1. **Resolve the workspace and requirements.** Resolve the project and customer through [brand](../brand/SKILL.md). Take the task from the request and read the project verification guide, feature map, linked behavior records, Stories, use cases, interface contract, and verification pack. When the verification skill already holds `funnels/`, `experiences/`, and `signed-in-review.md`, read those files first and carry their `story_ids`, `use_case_ids`, `tr_ids`, `operation_id`, and `ui_hook` values into `findings.json` and `handoff.json`.
   For a Next.js App Router repo, run [route-map.js](../funnels/route-map.md) with the saved funnels. List the moves that lead into, through, and out of the task. Walk each move the customer takes. A request about the whole app's navigation starts here and takes its tasks from the checks one at a time.
2. **Prove task completion on write-backed routes.** Derive walks from upstream use cases, behavior records, Stories, and API mutations (`POST`, `PUT`, `PATCH`, `DELETE`) in the linked contract.
   - Every write-backed route runs a `coverage_type: "task_complete"` walk that performs at least one mutating action (`click`, `type`, or `select`, never `press` alone), sets `"allow_submit": true` for real form submissions, reloads the page, and proves persistence with a passing post-reload `expect` step. Zero failed or drifted `expect` rows are allowed, even when walk `status` is `"proposed"`.
   - Read-only `GET` routes may declare `coverage_type: "render_only"`. A `render_only` walk must never claim write `operation_ids` in `trace`.
   - `trace` records exercised IDs only. Never claim an unexercised operation, use case, or test requirement.
   - Never weaken assertions when a user job fails or stops on a product defect. Mark the walk `coverage_type: "blocked_by_product_defect"` and record a matching severity 3 or 4 finding in `findings.json` with a `defect_tag` (`missing_ui_entry`, `hidden_control`, `misrouted_action`, `unexplained_block`, `cross_surface_mismatch`, `slow_route_tti`, or `tenant_hygiene_leak`) linked to the walk's `use_case_ids` and `tr_ids`.
3. **Seed realistic mixed-state loopback fixtures.** Test against realistic workspace contention instead of clean single-record fixtures. Seed competing channels, waiting drafts alongside create-new attempts, blocked loops, expired approvals, refused runs, and past-due calendar items while keeping external network requests denied.
4. **Add a user-authorized live logged-in Chrome pass when needed.** Keep `experience.js` and `auth.js` strictly loopback-only. When the user authorizes a live Chrome audit of a real signed-in workspace, capture redacted local evidence files in `<run-dir>`, tag each finding `"source": "live"`, and merge those findings alongside loopback runs in `findings.json`.
5. **Check cross-surface invariants and the 3-second TTI budget.** Across every route touched by the task, verify:
   - Matching counts across summary cards, tabs, lists, and detail views.
   - Connected-account availability wherever downstream actions depend on a connected account.
   - Valid in-page links that resolve to the intended object and route without dead ends.
   - Consistent 1-to-1 entity naming across surfaces.
   - Clean outbound metadata with zero tenant or internal fixture leaks (`tenant_hygiene_leak`).
   - A visible reason and a working recovery control on every `Blocked`, `Held`, `Refused`, and `Error` state (`unexplained_block`).
   - Route readiness within 3,000 ms (`tti_ms` <= 3000). Flag routes exceeding 3,000 ms (`slow_tti: true`) with `defect_tag: "slow_route_tti"`. Explicit `-loading` fixture states are exempt from `slow_tti`.
6. **Run the shared lenses and build a failure-first board.** Pass the verified windows to [improve-ui](../improve-ui/SKILL.md#signed-in-apps) with `surface: "app"`. Pass `--app` and `--verification-pack <file>` (or sibling `handoff.json` with `verification_pack`) to `map-page.js` so `board.html` computes `task_complete / total_use_cases` across deduplicated walks, reports passive populated walk counts, and places **Requirements and task failures** above visual polish.
7. **Validate the signed-in handoff.** Run `check-handoff.js --app` on `<run-dir>/handoff.json`. For numeric loss, pass the board's trusted aggregate file with `--cohort-evidence`. Stop on any validator failure. See the [app evidence commands](references/app-evidence.md#prove-the-app-task-before-scoring).

## Report the evidence

Cite the feature map entry, verification guide, and linked upstream IDs (`story_ids`, `use_case_ids`, `tr_ids`, `operation_id`, `ui_hook`). State which actor, route, coverage type, and saved result each fixture proves.
For each state, link the phone and desktop evidence, state the measured `tti_ms`, and name the exit. Identify the first action visible under blur.
For every `Blocked`, `Held`, `Refused`, `Error`, or failed step, quote the visible instruction and the recovery control's label. Check what that control actually does, and flag any missing step the message leaves out, such as signing in again. Report a successful retry separately from how easily a member can find it.
When filtering a list or acting across routes, check the active tab, matching counts, connected accounts, and saved record after navigation settles and after reload.
Report missing, blocked, or ambiguous evidence explicitly. A centered screenshot cannot establish what appeared on first paint, and a passive render walk cannot prove a write workflow.

Include the result of the expired session check, the event inspection, any user-authorized `source: "live"` findings with their local evidence paths, and the `task_complete / total_use_cases` coverage summary.
Report loss as `null` with a reason unless matched evidence supports a number.
When reviewing saved captures, separate observations from checks that still require a fresh browser run.
Withhold ranking and handoff until the evidence gate passes.

Public page and conversion reviews start with [improve-ui](../improve-ui/SKILL.md). To check a selected fix, use [verify-ui](../verify-ui/SKILL.md).

For skill evaluation, use the [paired prompts and rubric](evals/README.md).
