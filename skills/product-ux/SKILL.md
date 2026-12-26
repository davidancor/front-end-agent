---
name: product-ux
description: "Review whether a signed-in member can finish a named task in a protected app workspace. Use for authenticated workflow reviews, such as verifying a connection, deciding a waiting version, or building a deck, and for the navigation across a whole signed-in app."
license: MIT
compatibility: "Requires Node.js 22.12+, Chromium, and a project verification skill with disposable local fixtures."
metadata:
  author: "David Ancor"
  version: "0.12.0"
---

# product-ux

Read the [customer effort rules](../improve-ui/references/customer-effort.md) before judging or changing the interface. Identify the actor, task and saved result. Check empty, loading, populated and recoverable error states before the shared review.

1. Resolve the project and customer through [brand](../brand/SKILL.md). Take the task from the request and the actor, route, fixture, and expected exit from the project's verification guide.
2. Read the feature map and its linked behavioral record. When the project verification skill carries `funnels/`, `experiences/`, and `signed-in-review.md` seeded from an interface contract or verification pack, read those files first and carry their `story_ids`, `use_case_ids`, `tr_ids`, `operation_id`, and `ui_hook` values into `findings.json` and `handoff.json`. Establish what proves completion for the selected workspace and object. Use the saved result after reload when the task persists data.
   For a Next.js App Router repo, run [route-map.js](../funnels/route-map.md) with the saved funnels. List the moves that lead into, through and out of the task. Walk each one the customer takes. A request about the whole app's navigation starts here: take its tasks from the checks, one at a time.
3. Pass the task to [improve-ui](../improve-ui/SKILL.md#signed-in-apps) with `surface: "app"`. Use its evidence gate, lenses, ranking, board, and handoff. Report the blocker if any required proof is missing.
4. Run `check-handoff.js --app` on the handoff file. For numeric loss, pass the board's trusted aggregate file with `--cohort-evidence`. See the [app evidence commands](../improve-ui/references/app-evidence.md#prove-the-app-task-before-scoring).

## Report the evidence

Cite the feature map entry and its verification guide. State which actor, route and saved result the fixture proves.
For each state, link the phone and desktop evidence and name the exit. Identify the first action visible under blur.
For a failed step, quote the visible instruction and the recovery control's label.
Check what that control actually does. Flag any extra work the message leaves out, such as signing in again.
Report a successful retry separately from how easily a member can find it.
When filtering a list, check the active tab and a matching record after navigation settles and after reload.
Report missing or ambiguous evidence explicitly. A centered screenshot cannot establish what appeared on first paint.

Include the result of the expired session check and the event inspection for this task.
Report loss as `null` with a reason unless matched evidence supports a number.
When reviewing saved captures, separate observations from checks that still require a fresh browser run.
Withhold ranking and handoff until the evidence gate passes.

Public page and conversion reviews start with [improve-ui](../improve-ui/SKILL.md). To check a selected fix, use [verify-ui](../verify-ui/SKILL.md).

For skill evaluation, use the [paired prompts and rubric](evals/README.md).
