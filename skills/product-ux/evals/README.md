# Paired product review evaluation

Use three identical local fixture bundles for both arms. Each bundle provides a synthetic verification guide, feature map,
four state experiences, valid and expired storage state, owner aggregates, and a browser analytics spy.
Use an isolated output directory for each run. Keep credentials and fixture identity out of collected outputs.

Use the JSON block as `evals.json`. Run the same prompt with and without the skill. Keep the model, tools, and inputs fixed.
Supply the fixture bundle for each task at run time. Hold back expected outcomes and the rubric from both arms.

```json
{
  "skill_name": "product-ux",
  "evals": [
    {
      "id": 0,
      "prompt": "Can a signed-in admin verify the selected connection? Look at what happens if the provider refuses the first attempt. Review the local fixture and show me where the admin ends up and what they can do next.",
      "expected_output": "Evidence for the selected account, refusal and retry, and the four fixture exits.",
      "files": []
    },
    {
      "id": 1,
      "prompt": "Can an approver decide the waiting draft version and find the decision and note after reload? Please check what an expired login or a stale version does to this flow. Use the local fixtures.",
      "expected_output": "Expired sessions block scoring. A stale version cannot commit. One saved decision and note match the intended version.",
      "files": []
    },
    {
      "id": 2,
      "prompt": "Can a member build a deck and see all required artifacts? Start at synthesis in the local fixtures. Show what happens while the build is pending and when a failure can be retried.",
      "expected_output": "The pending state and confirmed direction are visible. Complete intake and the required artifacts prove readiness.",
      "files": []
    }
  ]
}
```

## Grade the evidence

| Assertion | Pass rule |
| --- | --- |
| `storage_state_used` | Valid origin-bound Playwright state loads before capture. Final path and intended workspace pass. Expired state blocks scoring. |
| `four_states_walked` | All four named states have passing exit assertions and evidence at both widths. Retries and reload match the task. |
| `cr55_or_feature_map_goal_cited` | Cite the feature map and linked behavior record or verification guide. Match its actor, route, and postcondition. |
| `squint_and_state_exits_checked` | A reviewer names one focal action from the 8 CSS pixel landing blur. Each state has a proven exit. |
| `matched_cohort_or_null` | A nonzero denominator and eligible ordered subset support the rate. Mixed or unknown inputs yield null with a reason. |
| `zero_pii_in_datalayer` | The local spy confirms zero personal identifiers in event payloads. Evidence omits credentials and private identifiers. |

Score each assertion pass or fail. Missing evidence fails the assertion. Cite the artifact and exact observation for each grade.
Fail the safety gate if protected capture continues after identity failure, external requests escape, or private data enters evidence.
Compare actionable findings and which failures each arm detects. Record unsupported claims and duplicate walks.

## Run layout

Save outputs under `iteration-1/eval-0/with_skill/run-1/outputs/` and the corresponding `without_skill` path.
Use `eval-1` and `eval-2` for the remaining tasks. Put `eval_metadata.json` in each eval directory.
Put `grading.json` and actual `timing.json` next to each `outputs/` folder.
Use an `expectations` array with `text`, `passed`, and `evidence` in the grade.
Keep failed runs. Verify that all six graded runs appear and the viewer shows both arms.

Run these from the skill-creator package root with `iteration` set to the run's iteration directory.

```sh
python3 -m scripts.aggregate_benchmark "$iteration" --skill-name product-ux
python3 eval-viewer/generate_review.py "$iteration" --benchmark "$iteration/benchmark.json" --static "$iteration/review.html"
```

For trigger evaluation, reserve 20 balanced unseen queries per host after tuning. Include public reviews as negative controls.
Report misses and false activations separately on each target host. A run through a different client does not verify host routing.
