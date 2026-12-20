# A file export

For any source with no connector: a CSV or JSON export the user puts in the repo. The entry in `sources.json` is `{ "type": "file", "id": "<path to the file>" }`.

## What to write down

- Match each row to a stage by its page path or its event name.
- The unit is the column's own name, in lower case. Never rename `users` to `sessions`.
- The period comes from the file's date columns, or from its name. When neither gives it, write `"period": null` and the note "period unknown". The merge then refuses to compute a drop-off for that row.
- Set `source` to `file:<file name>`.

## Signed-in task outcomes

Read owner-approved records through the project verification guide. Use one product and one entity unit per cohort.
Freeze the entry period, follow-up window, and observation cutoff. Count distinct eligible entrants whose follow-up window has elapsed.
Join each completed outcome to its entrant and exact task. Require the expected order and time window.
Match the workspace or project and the relevant object and version. Deduplicate retries and exclude unrelated or ineligible records.
Use committed outcomes. Browser events can show navigation. Worker traces can explain latency or refusals.
For first milestones, require sufficient history to establish the earliest committed completion or confirmed matching receipt.
Use unknown when eligibility, order, identity, completion, or history cannot be verified.

Save redacted aggregate counts and cohort proof in the run folder. Use one source for both observations and reference the evidence via `raw`.
Use the supported source and entity unit named by the project verification guide.
The evidence file is a JSON array. Each record holds `funnel`, `from`, `to`, `source`, `unit`, and `period`.
Also include `follow_up_days`, `cutoff`, `entered`, `completed`, and `method: "ordered-unique-eligible-subset"`.
Use inclusive UTC entry dates in `period` and an exclusive UTC cutoff. Allow every entrant the full follow-up period.
Compute numeric loss as `(entered - completed) / entered` to match the validator.
Keep raw identities, prompts, private recordings, and secrets out of saved evidence.
Leave missing observations empty and mark counts below 30 as `small sample`.
