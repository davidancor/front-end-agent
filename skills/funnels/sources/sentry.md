# Sentry

Use the Sentry connector in this session. It needs a sign-in first. When it is not signed in, say "Sentry connector not signed in". Add nothing to the file.

Sentry gives errors, not visitors. It never fills a count that drop-off uses.

## Calls

For each stage, list the unresolved issues of the last 14 days whose URL or transaction is one of its `paths`.

## What to write down

Add no observation. Fill the stage's `errors`, one entry per issue:

```json
{ "stage": "submit", "title": "TypeError: cannot read 'id' of undefined", "count": 14, "users": 9, "last_seen": "2026-10-03", "url": "<issue link>" }
```

Keep the ten issues with the most users per stage.
