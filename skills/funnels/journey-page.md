# The journey page

The journey page collects the evidence the project owner reviews. See the [Acme Example screenshot](reference/journey-page-example.png) and its [synthetic HTML fixture](reference/journey-page-example.html). Generate project reports with `scripts/map-page.js`.

Write the page for the project owner in plain language so they can approve a walk without reading a pattern, ID, or event name.

## What the page holds, top to bottom

1. **One sentence.** The single most important finding, with its numbers. "84 visits reached the catalog. 21 reached the shipping estimate."
2. **The customer.** Who they are and what hurts them, in a few lines, from the brand's files. Name the source. Add nothing new.
3. **Each journey as a strip of steps, left to right.** The main journey first. Each step card shows:
   - a plain label, what the customer does there
   - how many got there, as one large number with a bar, the dates, and "small sample" under 30
   - what it costs on a phone, in taps, keystrokes, and screens of scrolling, then the same for a desktop in smaller text
   - what hurts here, as plain sentences
   - when the stage file has them, the seven fields `goal`, `action`, `place`, `thought`, `mood`, `pain`, and `chance`, each as one plain line. A field with no value is not shown. A stage with none looks as it does today
   - between two steps: how many left, or "cannot say" and why in plain words
4. **Each walk as a row of large phone screens, in order.** One plain line under each screen. Then a table: what should happen, what happens today, and OK or Problem with its code. The desktop screens fold away.
5. **What you are approving.** Each walk in one line, and what it will keep flagging until fixed.
6. **The technical record,** folded away: the run, the browser tool, the patterns.

## Words

- Say "visits", "times", "taps", "keystrokes", "screens of scrolling". Never "sessions", "events", "page_view", "pass", "drifted".
- Say what the customer does and sees. "The page writes 90 into the box by itself." Never "s4 known N4".
- A stage that was not walked says why. "The robot never sends a real request on the live site."

## What you must write so the page reads well

The page takes its plain words from the files. Write them when you write the files.

| Where | Field | Example |
|---|---|---|
| funnel | `title` | "Getting a shipping estimate" |
| stage | `label` | "Gets a shipping estimate" |
| a target found by a CSS selector | `label` | "the consent box" |
| stage | `goal`, `action`, `place`, `thought`, `mood`, `pain`, `chance`. All optional | `pain`: "The estimate requires a postal code before showing any price." |
| `expect` step | `should` | "When the postal code is empty, the form asks for a five-digit postal code." |
| `expect` step | `today_is` | "It says nothing." Only when the page does not do what it should |
| customer file | `who`, `about`, `hurts`, `source` | from the brand's value map and Audience section |
| the run | the headline sentence | passed to `map-page.js` with `--headline` |

Each drop-off reason in `stage-data.json` is also plain words: "One number counts visits and the other counts estimate requests."
