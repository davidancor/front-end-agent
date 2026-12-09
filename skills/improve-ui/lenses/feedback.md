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
- Doherty threshold. The customer sees feedback within 100 ms, and a reply, an optimistic change, a skeleton, or a progress cue within 400 ms. Cite the control and both numbers. Method `laws-of-ux: doherty`.
- A tap with `first_change_ms` over 400 and `busy_at_400` false is a finding. Cite the control and both numbers. This is response time, not `target.transition_ms`.
- The rewarding moment stays in `visitor.md`. The end is the last window of the walk. It confirms what happened and names the next step. When it does not, that is a finding. When a submit is refused, write "end not walked" and do not invent an end. Ignore prefetch noise such as `ERR_ABORTED`. Read `opened_by` on the window. Cite the last window's shot. Name the walk's worst friction peak as well: the step with the highest `first_change_ms`, an error that reset the input, or a dead click. Fix the peak first, then the end. Cite the step id and the number. Method `laws-of-ux: peak-end`.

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

Motion craft, from `animation-principles`. Body is eyes. Compare the brand's motion tokens first, then each rival's value on the same kind of control, then the designer values. With no brand tokens and no rival, say "no brand tokens" and list both numbers. Source reads are `inferred` and need the step shot beside the `file:line`.

- Easing. When the runner records `page.ux_facts.linear_motion`, read it, then grep the CSS for `linear`. `linear` on anything but a spinner, progress bar, shimmer, or marquee is a finding. Enters use ease-out `cubic-bezier(0.16, 1, 0.3, 1)`, exits use ease-in `cubic-bezier(0.7, 0, 0.84, 0)`, moves that stay on screen use ease-in-out `cubic-bezier(0.65, 0, 0.35, 1)`. Method `animation-principles: easing`.
- Long lists. Staggering each item past the first 6 to 8, or a cascade over about 300 ms at 30 to 60 ms per item, is a finding. The rest of the items reveal together. The 100 ms group stagger above is never a finding by itself. Method `animation-principles: stagger`.
- Fast closing. A menu, drawer, modal, or sheet closes in one half to one third of its opening time, for example open 250 ms ease-out and close 100 to 150 ms ease-in. A close as slow as or slower than its open is a finding. Cite both durations. Method `animation-principles: fast closing`.
- Frequency of use. A flourish or a transition over 150 ms on a high-frequency control, such as a command palette, a row hover, or a tab switch, is a finding. Method `animation-principles: frequency`.
- Interruptible. A `@keyframes` animation or a pointer-blocking lock on a state the customer can reverse, such as a menu, drawer, toggle, or accordion, restarts and does not retarget from the current value. Flag it from the source and the step shot. Method `animation-principles: interruptible`.
- Origin. A dropdown, popover, menu, or card-opened modal that scales from the center and not from its trigger breaks cause and effect. Read `transform-origin` or `--radix-popover-content-transform-origin`. Method `animation-principles: origin`.
- Squash and stretch. Squashing or stretching text, numbers, or data is always a finding. A standard button keeps `scale(0.96)`. `scaleX(1.1) scaleY(0.9)` for 80 to 150 ms is kept for a playful toggle, like, or card. Method `animation-principles: squash and stretch`.
- Restraint. An anticipation wind-up of 60 to 200 ms, or an exaggerated pop (1.2x) or shake (three swings, about 300 ms), on a plain routine button is a finding. Method `animation-principles: restraint`.
- Secondary action. A secondary motion that outshines or delays the primary feedback is a finding. Method `animation-principles: secondary action`. Loose child parts may lag 20 to 60 ms with damping 0.7 to 0.85. Method `animation-principles: follow through`.
- Arcs. Diagonal travel over 40 px, such as fly-to-cart, on one straight linear path and not split x and y curves is a note. Method `animation-principles: arcs`.
- Object constancy. A sort, filter, or reorder that teleports rows and does not slide them is a finding. The fix is FLIP or a `layout` transition, 250 to 400 ms ease-out, with stable keys, and a crossfade under reduced motion. Method `animation-principles: object constancy`.
- Shared element. A card-to-detail zoom that duplicates or stretches the image is a finding. One element morphs with `object-fit: cover`, 400 to 500 ms, `cubic-bezier(0.32, 0.72, 0, 1)`, and a crossfade under reduced motion. Method `animation-principles: shared element`.

Waits and cues, from `loading-states` and `feedback-patterns`. Body is eyes. Read the source for what the runner cannot time, and mark it `inferred` with a shot.

- Spinner delay. A spinner that shows before about 300 ms, goes before about 500 ms and so blinks, or blanks content already on screen during a refresh is a finding. Method `loading-states: spinner delay`.
- Skeleton by wait. A full-page load of 1 to 10 s uses a skeleton that matches the layout, content fades in at about 160 ms ease-out, one left-to-right shimmer band crosses all shapes, and the shimmer stops under reduced motion. A small module uses a spinner. Under 1 s shows nothing. Method `loading-states: skeleton shape`.
- Labor illusion. A multi-step wait over 1 s that shows a generic spinner and not the real steps as they happen, about one per second, is a finding. Never add a delay to fast work. Method `loading-states: labor illusion`.
- Long waits. A wait over 10 s needs a progress bar with a percent, the amount done, a rounded stepped estimate, and a cancel control. It never moves backward. The runner stops at 1.5 s, so read the source and list it under what you could not verify. Method `heuristic-evaluation: 1 visibility of system status`.
- Busy button. A submit button that morphs or spins and does not lock a second submit and set `aria-busy` is a finding. So is a spinner flashed for work under 1 s where the button should go straight to the confirmation. Method `feedback-patterns: busy button`. A digit roll of about 300 ms per digit with `tabular-nums` is an option for a watched value. Skip it on high-refresh tables and under reduced motion.
- Change blindness. A distant update, such as a corner cart badge, needs a fly-to of about 400 ms with one pop of the target (1 to 1.16, about 200 ms), or feedback at the tap site with `aria-live`. With neither, it is a finding. Method `feedback-patterns: change blindness`.
- Toast stacking. Several toasts that cover content or the primary action are a finding. The designer stack shows at most 3, shifts older ones 14 px and scales them down 5 percent, expands and pauses the roughly 4 s timer on hover, and uses `aria-live="polite"`. Method `feedback-patterns: toast`.
- Hover delay. A first tooltip that opens at 0 ms is a finding. The designer range is 500 to 700 ms, then about 300 ms for neighbors, and closing is immediate. Information that touch users need and that lives only in a tooltip is a finding. Method `feedback-patterns: hover delay`.

Every motion suggestion carries a property, a duration, and an easing, for example "scale 0.96, 120 ms, cubic-bezier(0.2, 0, 0, 1)". The next run can then check it. Respect reduced motion.

For exact values and recipes, call `make-interfaces-feel-better` and `better-ui`.
