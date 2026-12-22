# Approved walk evidence

Use approved, synthetic experience fixtures. Capture the same task before and after on the same fixture origin and with the same browser driver. Run at 375 × 812 and 1280 × 800. Both themes are required unless the fixture explicitly declares `verification.themes`. Keep production records, query secrets and credentials out of the fixture and evidence.

## Declare the result

Add `verification.first_visit` and ordered `verification.outcomes` to each approved experience. Each outcome names its completing `step`, its `kind` and a `fields` object. A field uses a unique CSS selector and exact visible synthetic text, for example `"result": {"css":"#returns-policy","value":"Returns policy"}`.

- `document` requires a click or keypress and a `destination`. Capture the final document after redirects, including new tabs.
- `same-document` requires a click or keypress and a changed `destination`. Capture the visible result in the existing document.
- `state` requires a field to reach its approved visible value in the existing state.
- `persisted` requires an explicit `{"id":"reload","do":"reload"}` step after the click or keypress named by `save`.

Use absolute HTTP(S) URLs or paths relative to the fixture origin. Include relevant query parameters and fragments in `destination`. Document outcomes require a successful final main-document response. Check failed resources separately in the step ledger.

For signed-in tests, declare `verification.start` with `actor` and `workspace` field specs. Add other starting-state fields as needed. Every persisted outcome requires `actor`, `workspace`, `provider`, `object` and `outcome` fields. Add `version` when the task saves a version. Use disposable loopback storage state. The starting screen must distinguish the existing data from the approved saved result.

The signed-in fixture directory has four approved experiences sharing a goal and name stem. Suffix the names with `-empty`, `-loading`, `-populated` and `-recoverable-error`. Keep exit assertions in each experience. Assert the failure, retained input and successful retry in the recovery walk. If retry saves data, bind its own persisted outcome to the reload after retry.

## Declare consent and visits

Use `"first_visit":{"mode":"none","banner":"#consent"}` when no banner exists. Use the fixture's real banner selector, including hidden instances. For a banner, use `mode: "choices"` with `banner`, `accept`, `reject`, `choice` and `step`. Declare accept and reject as separate walks. The declared choice must be the first customer action and a click on its declared CSS selector. The runner observes both controls before setup and verifies that the banner closes after the click.

Use `mode: "returning"` only with a separate returning-visitor fixture. Declare a `prior` field showing its earlier consent. Seed the fixture before the walk with the appropriate prior state. Use setup only to wait for declared preparation, including nested waits. The runner rejects setup actions that can change customer state.

Give each checkpoint step a `window` label. The arrival, declared checkpoints, consent choice and outcome steps each get a visit ID. Arrival is `@arrival`. A completing step with ID `return` has visit ID `return:1`. Matching text and labels do not merge visits. Tail costs cover work after the last checkpoint.

For an approved shorter route, add `verification.shorter_route` with `change`, alternate `steps` and an ordered one-to-one `retained` mapping from original to alternate visit IDs. Keep the arrival and final checkpoints, consent choice and required recovery evidence. For capture, run a copy of the approved fixture with the alternate steps and omit only intermediate outcome specs whose steps were removed. For comparison, supply the original approval file and add `--shorter`.

## Run the comparison

```sh
node scripts/window-diff.js BEFORE_RUN AFTER_RUN --expected APPROVED_PUBLIC_FILE_OR_DIR
node scripts/window-diff.js BEFORE_RUN AFTER_RUN --app --expected APPROVED_APP_DIR
```

Exit 0 means the evidence matched and no metric rose. Exit 1 means a matched visit, segment, tail or walk total cost more. Exit 2 means invalid evidence and suppresses cost rows. Read older ledgers with `--historical` for diagnosis. Historical comparison does not verify a release.
