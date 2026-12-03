# Search Console

Needs `measure.gsc` from the brand pack, for example `sc-domain:acme.example`, and the service account file the brand pack names under `measure.ga4.credentials`.

It feeds the first stage only: how many visitors arrive from search, and on which page.

```bash
python3 - <<'PY'
import json
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
KEY = "<credentials path>"
SITE = "<measure.gsc>"
creds = service_account.Credentials.from_service_account_file(KEY, scopes=["https://www.googleapis.com/auth/webmasters.readonly"])
s = AuthorizedSession(creds)
url = "https://www.googleapis.com/webmasters/v3/sites/" + SITE.replace(":", "%3A") + "/searchAnalytics/query"
body = {"startDate": "<start>", "endDate": "<end>", "dimensions": ["page", "device"], "rowLimit": 500}
print(json.dumps(s.post(url, json=body).json()))
PY
```

## What to write down

- One observation per page and device in the first stage's `paths`, with the unit `clicks`. Put impressions and average position in `note`.
- Search Console data ends two to three days back. Use the dates it returned.

## When it is not connected

Say which file or permission is missing. Add nothing to the file.
