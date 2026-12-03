# feedback

What the page shows after each action, and where motion earns its place.

Reads: `effect.changed` on each `click` step, `first_change_ms`, `busy_at_400`, the `screenshot` before and after each acting step, each step's `reads` values, `target.transition_ms`, `console_errors`. From the last window: `opened_by` and `shot`. From `page`: charts and whether they have a name. From `page.first_paint`: `state`, `shot`, `shot_ms`, `shifts`, and `cls`. The screenshot of the step after each acting step, and the repo source for loading, toast, and motion code.

Answers:

- "can we add animation?"
- "what can delight the human"

Rules:

- After every action the customer must see that something happened, near where they acted.
- Read `effect.changed` first. An empty list is a finding. The step carries the flag `no-effect`. Name the control.
- Compare the two screenshots as the second check. A change in `effect.changed` that the eye cannot see is a finding too.
- A change that happens far from the control, or below the screen, is a finding: the customer does not see it. Cite the y positions.
- A press with a transition of 0 snaps. A transition over 400 ms of animation length on something the customer does often is slow. Cite `target.transition_ms`.
- A result that appears with no link to the input it came from needs one cue: a highlight, a count-up, or a label that names the input.
- Anything that takes over a second needs a state of its own: a skeleton or a progress line, never a frozen screen.
- Motion is never the only signal. Every animated change also has a color, an icon, or a label.
- A tap with `first_change_ms` over 400 and `busy_at_400` false is a finding. Cite the control and both numbers. This is response time, not `target.transition_ms`.
- The rewarding moment stays in `visitor.md`. The end is the last window of the walk. It confirms what happened and names the next step. When it does not, that is a finding. When a submit is refused, write "end not walked" and do not invent an end. Ignore prefetch noise such as `ERR_ABORTED`. Read `opened_by` on the window. Cite the last window's shot. Method `laws-of-ux: peak-end`.

Loading, from `loading-states`. The runner polls every 100 ms and stops at 1.5 s. It sees the 400 ms cue and changes up to 1.5 s. Body is eyes for each rule here.

- The 400 ms rule above counts a looping animation, an `aria-busy` element, or a progress element as a cue. A static gray skeleton reads `busy_at_400` false. Grep the source for the skeleton before the finding. With no shimmer and no `aria-busy`, the fix is one of those two. Method `loading-states: busy cue`.
- A first paint with `state` `blank` is a finding: the visitor saw nothing. Cite `shot` and `shot_ms`. Method `loading-states: never blank`.
- A first paint with `state` `paint-only` is a skeleton. Put `shot` beside the idle screenshot of the same window. Blocks that sit where the content lands are right. Blocks that differ move the page, so cite both shots and `cls`. Method `loading-states: skeleton shape`.
- Content that lands must not push what sits around it. Read `cls` and `shifts` in `page.first_paint`, and the same fields on each rival window. A non-zero value above every rival's is a finding. Cite the numbers and `shot`. Method `loading-states: layout shift`.

The runner does not see these, so list them under what you could not verify:

- a reply faster than 100 ms
- a wait over 1.5 s, with its progress bar, time estimate, and cancel control
- whether content fades in or pops
- whether a failed optimistic change rolls back
- whether a refresh keeps the scroll position

A `first_change_ms` of null means no change in 1.5 s. Write it that way. It is never a wait length.

Motion length, from `animation-principles`. Body is eyes. Compare the brand's motion tokens in `tokens_css` and `DESIGN.md` first, then each rival's value on the same kind of control. The designer numbers are comparison values and never a pass line. With no brand tokens and no rival, compare with the designer numbers. Such a finding lists both numbers and says "no brand tokens".

- Name the band of each `target.transition_ms`. The designer bands are 50 to 100 ms for button states and toggles, 150 to 250 for tooltips and fades, 250 to 400 for modals and page changes, and 400 to 700 for staged motion. A value outside the band for its job is a note. It becomes a finding when it also differs from the brand's token or from the rival numbers. Cite the control and all three numbers. Method `animation-principles: duration bands`.
- `target.transition_ms` is the longest CSS `transition-duration` on the tapped element. It does not see `transition-delay`, keyframe animations, easing, or child elements. When the motion lives there, read the source and mark the evidence `inferred`.
- A staged entrance or a list reveal is one sequence. The runner records one `transition_ms` per tapped control and no total. An entrance that ends before the page settles shows in no ledger field, and `page.reduced_motion` lists only what still runs. So read the page source on every review. Grep the CSS for `animation-delay`, `transition-delay`, and delays set per `:nth-child`. Grep the scripts for `setTimeout`, `delay`, and `stagger`. Add the total: the last item's delay plus its duration. The designer cap is 700 ms for the whole sequence. Compare the total with the brand's tokens and the rivals first. Cite `file:line` as `inferred`, and add the shot of the window that shows the sequence, because a finding needs a screenshot line. Method `animation-principles: sequence cap`.
- A stagger on a routine, high-frequency change, such as a row hover or a tab switch, is a finding. Cite the `file:line` of the delay or stagger and the shot of that step, and mark the evidence `inferred`. For a first load or a success state, the stagger value is the one in `make-interfaces-feel-better`, about 100 ms between groups. `animation-principles` says 30 to 50 ms per item. This lens keeps the `make-interfaces-feel-better` value until a measured case says otherwise, so 100 ms is never a finding by itself. Method `animation-principles: stagger`.

Messages that stay or go, from `feedback-patterns`. Body is eyes unless the rule names another.

- Put each message in the nearest place that works: at the control, then in its component, then a page banner or toast, then outside the page. A page-level toast for a change inside one component is a finding. Cite the control's `target.y` and the message position in the shot. Method `feedback-patterns: nearest first`.
- A toast is absent in the screenshot before the step and present in the one after. Cite both. A toast in neither falls under the `no-effect` rule above. The runner stops at 1.5 s, so it cannot time a toast. Read the timeout in the source, such as `duration`, `autoClose`, or `setTimeout`. Compare the brand's other toasts first, then rivals. The designer range is 3 to 5 seconds. Method `feedback-patterns: toast`.
- An error stays until the cause is fixed. Compare the shot after a bad value with each later shot while the field still holds that value. A message that is gone while the cause remains is a finding. Body brain. Cite both shots and the `reads` value. Method `feedback-patterns: error stays`.
- An action the customer can reverse, such as removing an item, archiving, or marking done, offers undo and does not ask first. Look for the undo control in the shot after the step. Look for `confirm(` or a confirm dialog in the source. A confirm on a reversible action is a finding with its tap cost. Body hands. Method `feedback-patterns: undo`.
- Keep the confirm before money moves, data is deleted for good, or personal data is shared. `effort.md` calls that step protective. A fix never swaps it for undo. Method `feedback-patterns: undo`.

The micro-interaction spec, from `micro-interaction-spec`. The spec the review writes for each input has trigger, rules, feedback, and loops. Add two fields. Body is eyes.

- Duration and easing. Fill the duration from `target.transition_ms`, and add any `transition-delay` from the source. Fill the easing from `transition-timing-function` in the source. Write "not read" for a field the evidence does not hold. The designer note is that most micro-interactions run 100 to 500 ms. Compare the brand's tokens first. Method `micro-interaction-spec: duration and easing`.
- Accessibility. Say what the interaction does under reduced motion, whether a color, icon, or label also carries the change, and which key reaches the control. Read `page.reduced_motion` when the runner records it, else the `prefers-reduced-motion` block in the source. Read the key from `page.tab_order`. Method `micro-interaction-spec: accessibility`.

Every motion suggestion carries a property, a duration, and an easing, for example "scale 0.96, 120 ms, cubic-bezier(0.2, 0, 0, 1)". The next run can then check it. Respect reduced motion.

For exact values and recipes, call `make-interfaces-feel-better` and `better-ui`.
