# Clarity

Needs `measure.clarity.project_id` from the brand pack, and the token in the environment variable that `measure.clarity.token_env` names.

## The export API

```bash
curl -s -H "Authorization: Bearer $<token_env>" "https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=3&dimension1=URL&dimension2=Device"
```

- It reaches back three days at most.
- The API allows few calls a day. Use one call per run, and save the raw answer in the run folder.
- Keep only the rows whose URL is in a stage's `paths`.

## Heatmaps and recordings

These exist only in the browser. Use the Chrome tools on `https://clarity.microsoft.com/projects/view/<project_id>/heatmaps` and `/impressions`, in the user's signed-in Chrome. Read, never change a setting.

## What to write down

- One observation per metric and stage, with the unit spelled out: `sessions with dead clicks`, `sessions with rage clicks`, `sessions`. Add `"of": <total sessions>` beside the count.
- Scroll depth goes in `note`, with the device.
- Each recording you opened goes in `recordings`: its id, the stage, and one line on what the visitor did.
- Almost every Clarity count is under 30. Mark it "small sample".

## When it is not connected

Say which environment variable is missing. Add nothing to the file.
