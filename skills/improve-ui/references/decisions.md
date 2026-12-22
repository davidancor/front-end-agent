# Decision evidence

Save `decisions.json` beside the current `ledger.json` and `findings.json`.
Copy the ledger UUID into `review_id`.
Use the walk's exact `name`, `size`, `theme` and the window's `visit_id` in each decision's `state`.

Cover each inventory item once.
Use `{"id":"header"}` to cover the whole item, including an icon with empty text.
Use `{"id":"header","words":[0,2]}` to cover the first two words.
Indices start at zero and exclude the end.
Words are Unicode letters, marks or numbers, with internal apostrophes counted as part of the word.
Ranges cannot overlap or leave gaps.
Use separate IDs for repeated items.
Inspect every required visit. Resolve incomplete frames or virtualized content and recapture before ranking.
For each item flagged `inspect`, add one record to the top-level `inspections` array in `decisions.json`.
Supply its `id`, `state`, local evidence `file`, an `observation`, and the exact visible words in `text`.
Use an empty string only after confirming the image has no words.
Its transcript follows the captured text when checking word ranges. Missing or stale inspection proof blocks ranking.

```json
{
  "review_id": "9e83a7ee-5855-4470-8df2-449e7383b573",
  "decisions": [
    {
      "state": {"name":"connections","size":"phone","theme":"dark","visit_id":"arrival"},
      "targets": [{"id":"progress-count"}],
      "action": "delete",
      "reason": "The header and filter repeat the same count.",
      "change": "Remove the duplicate count from the header.",
      "confidence": 91,
      "evidence": {
        "scope": {
          "action": "delete",
          "state": {"name":"connections","size":"phone","theme":"dark","visit_id":"arrival"},
          "targets": [{"id":"progress-count"}],
          "change": "Remove the duplicate count from the header."
        },
        "file": "connections-checks.txt",
        "observation": "The header and filter both showed 3 of 5 connected.",
        "checks": {
          "safeguards": "Retained status is exposed to assistive technology and focus order stays intact.",
          "loss": "The count stops appearing in the heading.",
          "retained": "The same count remains visible beside the filter."
        }
      }
    },
    {
      "state": {"name":"connections","size":"phone","theme":"dark","visit_id":"arrival"},
      "targets": [{"id":"meta-logo"}],
      "action": "keep",
      "reason": "The familiar mark helps visitors find Meta and Instagram."
    }
  ]
}
```

A `keep` needs only state, targets, action and reason.
An `add` uses empty targets and a state. Keep decisions still cover existing items.
For each proposal, attach a nonempty local evidence file and describe the exact observation.
In `evidence.scope`, record the action, state, targets and change that the evidence actually supports.
A change to any of those fields requires evidence for the new scope.
Use `safeguards` for permissions, warnings, keyboard access, accessible names and recovery where applicable.

| Action | Additional evidence checks |
| --- | --- |
| `delete` | `loss` describes what becomes harder or impossible. `retained` identifies the accessible alternative. |
| `consolidate` | `equivalence` compares the repeated items or result sets. `retained` identifies what stays available. |
| `show conditionally` | `condition` explains when the item hides and returns. `retained` covers both states. |
| `relocate` | `destination` explains the destination's purpose. `destination_inventory` describes existing controls, icons and messages. `placement` justifies the move. `retained` identifies accessible routes. |
| `emphasize` | `attention` compares dominance before and after, including the main action. |
| `add` | `attention` explains the new cue's cost. `effort` explains what work it saves. |

A relocation also needs a top-level `destination` on that decision.
Identify the inventoried destination visit with the same fields as `state`.
For a move within one visit, add `id` naming the distinct destination item, such as the Connections heading.
Include that tuple as `evidence.scope.destination`.
Keep a shortcut when its point-of-use benefit outweighs the repetition.
Record no addition when the new cue would cost more attention than it saves.

Run `node scripts/check-findings.js --before-ranking <run-dir>` before assigning codes.
After ranking, set `code` on each proposal to its unique finding code, such as `F1`.
Copy the exact `change` into that finding's `fix`.
Split unrelated changes before assigning codes.
Use `fix: "none"` for a finding with no proposed action.
Run `node scripts/check-findings.js <run-dir>/findings.json` before building the board.

A numeric `confidence` above 90 qualifies only with complete coverage, a current binding and the required proof.
Missing proof stays pending on the board. Invalid coverage or bindings prevent board creation.
The checks validate file references and evidence fields. The reviewer judges whether the observations support the action.
In the handoff, place `ledger.json` first and record eligible codes in `picked`.
Apply changes only with explicit implementation approval for those exact actions and states.
Historical evidence can be read and handed off with an empty `picked`.
