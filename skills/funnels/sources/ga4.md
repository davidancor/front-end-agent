# GA4

Needs `measure.ga4.property` from the brand pack.

Use the GA4 connector in this session. Its tools end in `run_funnel_report` and `run_report`. A brand may have its own connector, such as `ga4-acme`. Find the connector and load its reporting tools in the current client.

## Calls

Filter `hostName` to the brand's domain on every call, so `localhost` stays out.

1. **The doors.** `run_report` with the dimension `landingPage` and the metrics `sessions` and `totalUsers`, sorted by sessions. Leave out every path in `<verify skill>/funnels/doors.json` `exclude`. Write the ranked list into `stage-data.json` as `doors`. A door with more than 3 sessions per user is marked `suspect`, since repeat visits or a bot can fill it. It ranks last until someone checks it.
2. **The stages, per page.** `run_report` with the dimensions `pagePath` and `eventName` and the metrics `totalUsers` and `eventCount`. Filter `pagePath` to the stage's `paths`, unless `paths` is `*`, and `eventName` to the funnel's events. Keep the per-page counts in `by_path`. The stage total comes from call 3.
3. **The funnel.** `run_funnel_report` with one step per stage, in order. A step is the stage's `event`. When `paths` is not `*`, add a `pagePath` filter with the stage's pages to the step. Break down by `deviceCategory`.
4. **The events.** `run_report` with the metric `eventCount` and the dimensions `eventName` and `date`, filtered to the funnel's events. The first date with a count tells you when each event went live.

The funnel report's next-page view returns at most 5 rows. Use it for one door at a time, never for the door list.

## What to write down

- The funnel report returns active users per step. Write them with the unit `users`.
- `sessions` is the unit `sessions`. `eventCount` is the unit `events`.
- The default period is the last 28 days, ending yesterday. For an event that went live inside the period, use its first day and note it.
- A user can open two pages of one stage. Never add the per-page users of call 2 and call it the stage's users. The stage's users come from call 3.

## When the connector has no access

A connector can answer "403 User does not have sufficient permissions for this property". Then call the Data API with the service account file the brand pack names under `measure.ga4.credentials`:

```bash
python3 - <<'PY'
import json, os
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
creds = service_account.Credentials.from_service_account_file(os.path.expanduser("<credentials path>"), scopes=["https://www.googleapis.com/auth/analytics.readonly"])
s = AuthorizedSession(creds)
body = {"dateRanges": [{"startDate": "<start>", "endDate": "<end>"}], "dimensions": [{"name": "landingPage"}], "metrics": [{"name": "sessions"}, {"name": "totalUsers"}]}
print(json.dumps(s.post("https://analyticsdata.googleapis.com/v1beta/<measure.ga4.property>:runReport", json=body).json()))
PY
```

The funnel report lives on `v1alpha`, at `<property>:runFunnelReport`. Save each raw answer in the run folder. Never print the credentials file.

## When nothing works

Say "GA4 not reachable for <brand>", name the property id, and quote the literal error. Add nothing to the file.
