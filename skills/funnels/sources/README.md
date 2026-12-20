# Data sources

Each source has one file in this folder. It says which tool to call and what to write down. Every source's numbers land in the same file, in the same form.

## Which sources a brand has

1. Each key in the brand pack's `measure` block: `ga4` uses [ga4.md](ga4.md), `clarity` uses [clarity.md](clarity.md), `gsc` uses [search-console.md](search-console.md).
2. Each entry in `<verify skill>/funnels/sources.json`: `sentry` uses [sentry.md](sentry.md), `file` uses [file.md](file.md).
3. A source with no file here has no adapter yet. Say so, write the adapter file first, then use it.

When a brand lists no source, look for one: the repo's `package.json`, the tags in its layout, and the connectors in this session. Propose the entry to the user. When there is truly none, write no file. The map then says "no visitor data".

## The file

Write every number into one file, `<run-dir>/stage-data.json`. One entry per funnel, and under it one entry per stage, in the funnel's order.

```json
{
  "doors": [
    { "path": "/", "sessions": 123, "users": 101, "period": { "start": "2026-09-06", "end": "2026-10-03" } },
    { "path": "/products/desk-lamps", "sessions": 19, "users": 11, "suspect": true }
  ],
  "funnels": {
    "calculator": {
      "stages": [
        { "id": "arrive", "observations": [
            { "source": "ga4", "unit": "sessions", "count": 48,
              "period": { "start": "2026-09-20", "end": "2026-10-04" },
              "by_device": { "phone": 29, "desktop": 17, "tablet": 2 },
              "by_path": { "/tools/shipping-estimator": 30, "/tools/delivery-estimator": 18 },
              "raw": "ga4-stages.json", "note": "" } ],
          "errors": [], "recordings": [] }
      ],
      "drop_off": [
        { "from": "arrive", "to": "use", "value": null, "why": "sessions against events" }
      ]
    }
  }
}
```

`doors` is the site's landing pages, ranked, from the GA4 file. `by_path` splits a stage's count across its `paths`. `raw` names the saved answer in the run folder, so every number traces to a file.

Fill `drop_off` for each pair of neighboring stages. `value` is `1 - completed / entered`.
For a numeric result, require the same source, the same unit, and the same dates.
The app stage-data validator checks these fields against trusted aggregate evidence.
Verify cohort membership separately. Require a positive denominator and prove completions are an ordered subset of eligible entrants.
For missing or incompatible evidence, write `"value": null` and give the reason in `why`.
A funnel with no entry shows "no visitor data" on the map.

Keep wait samples and latency percentiles in a separate evidence file. Stage rows carry counts.

## Rules

- `unit` is the literal unit the tool returned: `sessions`, `users`, `events`, `clicks`, `impressions`. Never convert one into another.
- `period` holds the dates the tool returned for that number. When an event began later than the period start, use the event's first day and say so in `note`.
- A stage with no data gets no observation. Never fill a gap with an estimate.
- A count under 30 gets the note "small sample".
- Leave out traffic from `localhost` and from the team's own sessions when the tool can filter it. Say in `note` when it cannot.
- A source that is not connected adds nothing. Tell the user which one, and the fix, in one line.
