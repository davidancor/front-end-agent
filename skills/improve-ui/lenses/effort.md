# effort

What the task costs the customer, stage by stage, and what can go.

Reads: `ledger.json` step `clicks`, `keys`, `scroll_px`, `flags`, each experience's `totals` and `budget`, the `totals` of each rival ledger, `page.links_first_screen`, `page.choices`, and the verdicts in `sweep.json`. From `stage-data.json`: the count per stage, and heatmap notes.

Answers:

- "List the number of clicking, typing, and scrolling."
- "Which clicks, typing, scrolling can be deleted?"
- "What causes additional/unnecessary clicks/typing/scrolling or steps/friction that leads to drop off?"
- "Can the number of steps be reduced? improved?"
- "Can we pre-fill?"

Rules:

- Group the steps into what the customer does: arrive, enter, read the result, act. Give the clicks, keys, and scroll screens for each group, on phone and on desktop.
- A step with the flag `below-first-screen` is a finding when it is the first input, the first result, or the goal button. Cite its `scroll_px` and the screenshot.
- A step with the flag `retyped-default` is a finding: the default was wrong for this customer, or the field should start empty with a hint.
- A typed value the page could already know is a pre-fill finding: a value from an earlier stage, from the URL, or from the browser's autofill. The flag `no-autocomplete` names the fields that block autofill.
- A choice that arrives empty is a finding only when option data shows most visitors pick one option. Option data means a GA4 event parameter per option, or a split-test result. Cite the share, the unit, and the dates. Count picks made before the default existed, or in a split test with an empty arm.
- A rival default, or the customer card, is `reference` evidence, never proof.
- Before that finding, run "Boxes that arrive ticked" in `visitor.md`. A consent, an opt-in, a paid add-on, or auto-renew never arrives ticked, whatever the data says.
- Two steps that always follow each other with no choice between them are one step. Say which to merge.
- A step that confirms before money moves, data is deleted, or personal data is shared is protective. Report its cost and keep it. It is never a cut or a merge.
- A consent, an opt-in, a paid add-on, or auto-renew is never a pre-fill. It follows "Boxes that arrive ticked" in `visitor.md`, step 6.
- A control in the first screen that the heatmap shows almost nobody taps, and that pushes the first input down, is a cut. Cite the tap share and the pixels it costs.
- A control in `sweep.json` with `verdict` `dead` or `dead-after-first` is a finding. Name the control.
- Totals over `budget.baseline` are a finding by themselves: this stage got more expensive.
- A lookup that cuts typing is a finding. This is Parkinson's law read as an effort rule. Read the `keys` of each `type` step, and the stage `totals`. Find fields that one short key could fill, such as a postcode or ZIP code that returns the city and state. The guide's example is an address, from about 30 keys to 7. Cite the keys now, the keys with the lookup, and each rival's `totals.keys` for the same stage first. The 30 and the 7 are an example and never a target. Body hands. Method `parkinsons-law: lookup`.

- Goal gradient. In a multi-step onboarding or setup checklist, count the steps the visitor already finished, such as account created or email verified, so progress starts above 0 percent. Show the percent and the steps left, and put the shortest remaining task next. Body `brain`. Method `laws-of-ux: goal-gradient`.
- A ZIP to city and state lookup, card type from the first digits, and a country from the locale are Tesler's law in `brain.md`, Pre-fill. When the finding is the typing saved, report it here as `parkinsons-law: lookup`, and not twice. Hidden primary controls and disclosure deeper than 2 levels are `brain.md`, Choices at a decision.

Each finding names the stage, the step id, the number, and one change.
