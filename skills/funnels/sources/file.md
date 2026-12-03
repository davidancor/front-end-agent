# A file export

For any source with no connector: a CSV or JSON export the user puts in the repo. The entry in `sources.json` is `{ "type": "file", "id": "<path to the file>" }`.

## What to write down

- Match each row to a stage by its page path or its event name.
- The unit is the column's own name, in lower case. Never rename `users` to `sessions`.
- The period comes from the file's date columns, or from its name. When neither gives it, write `"period": null` and the note "period unknown". The merge then refuses to compute a drop-off for that row.
- Set `source` to `file:<file name>`.
