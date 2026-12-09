# errors

What happens when the customer gets it wrong, and whether the page helps.

Reads: `ledger.json` `expectations` with their `state`, `value`, and `step`, every `cases` walk, each step's `reads`, `console_errors`, and `failed_requests` with their status. The screenshot after each case. The repo source for retry and draft-save code. From `stage-data.json`: `errors` from Sentry, and dead clicks or rage clicks.

Answers:

- "What causes ... steps/friction that leads to drop off?"
- "Can we pre-fill?"

Rules. For each `known` or `drifted` expectation, and for each of the five cases, ask four things in order:

1. **Prevented.** Could the control make the mistake impossible: a range, a smart default, the right keyboard, a disabled option that cannot work, the right input type, a field limit? For an irreversible delete of a repo or an account, the action-named button ("Delete pixel-garden") stays disabled until the visitor types the exact name. An undoable action skips the confirm. Method `error-handling-ux: poka-yoke`. For a numeric field filled as `1,200`, the finding is the Liberal in check in `brain.md`. That finding accepts `1,200` as 1200.
2. **Detected.** Does the page notice at once, at the field, before the customer moves on? Format and password rules show up front and tick off live as each is met, with a small pop of about 260 ms. A red error never shows while the visitor types in a field for the first time. Check on blur, then re-check live so the error clears the moment it is fixed. Method `error-handling-ux: inline validation`.
3. **Explained.** Does a message say what happened and what to type, in plain words, next to the field? Space for the message is reserved so the layout never shifts (`cls`), and the message is linked with `aria-describedby`. Method `error-handling-ux: inline validation`.
4. **Recoverable.** Is the customer's input kept as typed, with the typed text intact, so they fix it and do not start over?

- A value that the page changes in silence fails 2, 3, and 4. That is the worst case. Cite the `reads` value before and after.
- A result shown for an input that makes no sense is a finding: the page should refuse, not compute.
- A `console_errors` or `failed_requests` entry on a step is a finding with the literal text.
- A Sentry issue on the stage's path is a finding with its user count.
- Dead clicks mean the customer expected something to be a control. Name the element from the heatmap or the recording.

Each finding says which of the four checks failed, and gives the exact message to show.

By context, from `error-handling-ux`. These read the `failed_requests` entries, the `reads` values, and the screenshot after the step. Body is brain unless the rule names another. A context the walk never reaches gets "not walked" and no finding.

- Page. A document request in `failed_requests` with status 400 or above, such as a 404 or a 500, needs a message that says what happened, plus a retry or back control. A blank page or a bare status code is a finding. Body hands for the missing control. Cite the entry and the shot. Method `error-handling-ux: page`.
- Network. A `failed_requests` entry for a data call needs a banner or an inline message with a retry control. A silent empty panel is a finding. Cite the entry, the shot, and whether the control exists. Body hands. Method `error-handling-ux: network`.
- Empty results. A step whose list comes back empty, seen in the shot or in a `reads` count of 0, needs a message and one next step, such as a wider search, a clear-filters control, or a suggestion. A blank panel is a finding. Cite the step id and the shot. Method `error-handling-ux: empty results`.
- Permissions. A `failed_requests` entry with status 401 or 403, or a screen that says access is denied, must say what access is needed and how to get it. A bare "Forbidden" is a finding. Cite the status and the shot. Method `error-handling-ux: permissions`.
- Auto-retry. For a `failed_requests` entry on a GET with status 502, 503, or 504, or a network error text, read the source for a retry with growing waits, such as `retry`, `backoff`, or `refetch`. A GET that fails once and goes straight to an error message is a finding. Mark the evidence `inferred`. Body hands. Method `error-handling-ux: auto-retry`.
- Auto-save. Typed input should survive a reload or an accidental close. Read the source for `localStorage`, `sessionStorage`, or a draft save near the form. None is a finding that cites the stage's `totals.keys` as the cost of retyping. The runner never reloads mid-walk, so write "reload not walked" and mark the evidence `inferred`. Body hands. Method `error-handling-ux: auto-save`.
- Never clear the form. After the page refuses a bad value, read the `reads` of every other field before and after. A field that was emptied or reset is a finding, even when it was not the field at fault. Check 4 above covers the field at fault. Cite the field, the value before, and the value after. Body hands. Method `error-handling-ux: keep the form`.
