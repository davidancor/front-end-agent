# visitor

The visitor pass, window by window. It runs on every window of every walk, ours and each rival's, before any lens. A window is one screen the visitor sees. The runner records each one in the ledger.

Read each window as a first-time visitor. Check how much effort it takes to understand the page, see the next action, and reach it.

Method: `heuristic-evaluation`. Every finding carries `body` (`hands`, `eyes`, or `brain`), a `method` string that names the heuristic, and `window`, the window's name. A finding that hurts none of the three bodies is deleted.

## Read the windows

Pull them with `jq`, never the whole ledger:

```bash
jq -c '.experiences[] | .page.markdown_file as $markdown_file | {site, visitor, size, windows: [.windows[] | {n, window, path, cost, shot, full_shot, text, layout, controls, opened_by, markdown_file: $markdown_file}]}' "<run-dir>/ledger.json"
```

Do the same for each `ledger.json` under `<run-dir>/rivals/`. Open each window's `shot` and `full_shot` as you read it.

## For each window

1. **The question.** Write, in the visitor's words, what this visitor wants to know on this screen. Write it as a job statement: "When [situation], I want to [motivation], so I can [outcome]." The situation is this window for the walk's `visitor`: someone thinking about a medicine asks a different question than someone already on it. Read it from `visitor`, `path`, and `opened_by`. The motivation is what the visitor wants to know or do here. The outcome is what the next window gives, read from its `path` and `text`. On the last window, write what the visitor leaves with. This is `better-writing`, section "Answer the question the reader brought". Load that skill and follow the section.
2. **The first line.** Does the first line of `text` answer the question? Write yes or no, with the line. When the answer sits off the screen, above or below, that is a finding with the `cost` that got the visitor here.
3. **Each piece.** Run `better-writing`, section "The first-time visitor pass", on the screenshot. For every piece write keep, cut, or move, with the reason in a few words. A piece that does not help this window's question is a cut.
4. **Hands.** Read `cost`. A window that needs scroll to reach its own answer is a finding. Name each inner box that scrolls sideways. Name an input the visitor must scroll back up to reach after seeing its result. A tap that changes nothing belongs to `lenses/feedback.md`, a dead control to `lenses/effort.md`.
5. **Eyes.** Count the longest line in characters. Over 75 is a finding, by `better-typography`. Search the page source for autoplay, marquee, carousel, and looping animation, and name the file. Check that each interactive or scrollable surface carries a visible signifier: a drag handle on a bottom sheet, a chevron on a row that opens, a cut-off card at the edge of a row that scrolls sideways. A tap that misses a required gesture should draw a short hint of 300 to 500 ms that does not block. A surface with none is a finding, `heuristic-evaluation: 2 match with the real world` or `heuristic-evaluation: 6 recognition over recall`. Text size and contrast belong to `lenses/comfort.md`. Run `lenses/layout.md` on this window's `shot`, `full_shot`, and `layout` facts.
6. **Brain.** The law checks live in `brain.md`, next to this file, so load that file with this pass. These rules live here and nowhere else:
   - Plain words. Compare each term in `text` and in `controls` with the customer card, `who`, `about`, and `hurts` in `customer.json`. Count every term the card does not use. An internal name from the brand hand-over is a finding at any count.
   - Two controls that sound the same. Two names in `controls` with near-equal words and different targets.
   - A label that promises one thing and opens another. Compare it with the next window's `path` and `text`, or with `first.after` in `sweep.json`.
   - The moment that rewards. Name it, such as a summary or a checkmark that draws. When a walk has none, write where one could go. Also name the single most frustrating step in the walk, since people remember the peak and the end. Pretty screens feel easier and hide friction in what visitors say, so the measured walk costs (`clicks`, `keys`, `scroll_px`, dead controls) govern every finding, and the most-used action earns the extra polish.
   - Boxes that arrive ticked. List each checkbox, switch, radio, or plan that shows chosen although no earlier step of the walk touched it. It is a finding, `body` `brain`, when it opts the visitor in, adds a price, records consent, or auto-renews. No lift, test, or rival majority excuses it. Read `page.choices` once the runner writes it. Until then search the page source for `checked`, `selected`, and a preselected plan.
7. **Pressure.** Ask of each window: does it serve the visitor or push them? Each tell that holds is a finding.
   - Unbacked number (`brain`). A count, clock, or stock claim in `text`, such as units left or people viewing. Search the page source for the value behind it. A clock that restarts on load or ends at a fixed value is a finding. Name the file.
   - Lopsided choice (`eyes`, `hands`). Compare the accept and the decline in `controls`. A decline under half the width of the accept, or under 75 percent of its height, is a finding. So is a decline that takes more taps than the accept. Give both numbers.
   - Shaming wording (`brain`). A decline name that describes the visitor and does not name the action. "Skip" names the action.
   - Forced action (`hands`, `brain`). A permission, data share, or upsell window with one way forward and no decline. The same holds for an answer that sits behind a form field.

   A box that arrives ticked has its own rule in step 6. Do not list it twice.
8. **Against the rivals.** For each rival window with the same name, write one line: what the rival shows that ours does not, and at what cost in taps and words. Mark it borrow or avoid. A rival that answers the question in fewer taps is a finding on our window, with both costs.

## Write

- `<run-dir>/windows.json`: one note per window, `{ "site", "visitor", "n", "question", "answers" }`. `question` is the job statement from step 1. `answers` is "yes" or "no", then the first line. `map-page.js` prints each note under its window.
- Each finding in the shape `SKILL.md` gives, with `lens` set to `visitor` and `window` set to the window's name.

The lenses run next, on top of this pass.
