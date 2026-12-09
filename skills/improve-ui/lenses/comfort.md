# comfort

Eye fatigue: how hard the page is to read and to scan, in light and in dark.

Reads: `page.tiny_text`, `page.low_contrast`, `page.page_screens`, `page.radii`, `page.body_background`, `theme_changes_page`, `page.first_paint`, `page.ad_like`, `steps[].target.ad_look`, `page.charts`, the screenshots in both themes. When the runner records them: `page.blur`, `page.zoom`, `page.forced_colors`, `page.reduced_motion`, and `page.tokens` with `type_steps`, `body_px`, `root_variables`, `first_screen`, and `whole_page`. When it is in the run folder: `site-tokens.json`. From the brand: `tokens_css`, the kit, `DESIGN.md`.

Answers:

- "humans have eye fatigue - what can delight the human"
- "Light mode/ dark mode?"

Rules:

- Text under 12 px is a finding, with the count and four samples. Body text under 16 px on a phone is a finding.
- Text contrast under 4.5 to 1, or under 3 to 1 for large text and for the edge of a control, is a finding with the measured ratio.
- One screen should have one thing that draws the eye first. Look at the first-screen screenshot. Name what draws the eye, and say whether it is the goal. The goal is the control the last click step taps. That control is the one action in `better-colors`, section "Fill exactly one action per view". The count of filled actions is evidence only. Convert a copy of the saved PNG to grayscale in an image viewer or with ImageMagick (`magick input.png -colorspace Gray gray.png`). The primary action should still draw the eye.
- Von Restorff. Two highlighted actions, or two recommended badges, in one view cancel each other out. Count the filled actions in the first-screen shot. More than one is a finding with the shot. Method `laws-of-ux: von-restorff`.
- Judge `page.first_paint`, not the page after idle. Read `shot`, `state`, `fcp_ms`, and `cls`. Run the rule above on that shot. `paint-only` means the visitor first saw a skeleton. When this shot and the idle screenshot differ in what draws the eye, the first paint wins. Cite `shot`, `fcp_ms`, and `cls`.
- Squint test. When the runner records `page.blur`, open the blurred first-screen shot. Name the one thing that still stands out most, and say whether it is the goal control named in the one-thing rule. Another element standing out most is a finding with the shot. The fix changes size, weight, or color and deletes no content. Run the check again on the new first screen. Without `page.blur`, write "blur not run" and keep the gray check in the one-thing rule. Body eyes. Method `squint-test: blur`.
- Count the type sizes and the radii in use. More than the brand's tokens define is drift. Name the values that are not tokens.
- A page many screens tall with the goal at the bottom tires the customer before they act. Cite `page_screens` and where the goal sits.
- The goal control named above must not look like an ad. Read `steps[].target.ad_look.flags` and `page.ad_like`. Name the flags: `image-only`, `iab-size`, `ad-word`, `looping-animation`, `iframe-on-top`. `ad-word` is a prompt to judge, never an automatic high finding by itself.
- When `theme_changes_page` is false, the page has one theme. Say so. When it has two, check both screenshots for contrast and for images that glare in dark.
- Compare measured values with the brand's own tokens first. A deviation from the brand is listed apart from a new idea.
- Flagged steps stay findings on a polished window. Skip a `no-effect` step that opened a window (`opened_by`). Count `retyped-default` and `dead` verdicts in `sweep.json`. Cite the walk and the step id. The counts speak before the screenshot. Severity uses the 0 to 4 scale in `rank.md`.
- A page with entries in `page.charts` follows [charts.md](../references/charts.md). Run its four rules on each chart. Body eyes.

Dark mode, from `dark-mode-design`. Body is eyes. Read the dark entry of each walk. Compare the brand's dark tokens in `tokens_css` first, then each rival's dark window. The designer values are comparison values and never a pass line. A brand with no tokens does not skip these rules. With no brand tokens and no rival, compare with the designer values. Such a finding lists the measured value beside the designer value and says "no brand tokens".

- Base and text. The designer values are a base of `#121212` and text of `#E0E0E0`, never pure `#FFFFFF`. Read the base from `page.body_background` on the dark entry. Read the text color from the brand's dark text token, from the text variable in `page.tokens.root_variables` on the dark entry, and from the dark shot. A value that differs from the brand's token is drift. With a brand token, pure white text on a near-black base is a note that lists both values. With no brand token, a pure black base `rgb(0, 0, 0)` or pure white text `#ffffff` is a finding. Cite the dark entry, both values, and the designer values. Method `dark-mode-design: base and text`.
- Primary colors. The designer step is 10 to 20 percent less saturation in dark than in light. Compare the primary token in light and in dark in `tokens_css`, then the two shots. With brand tokens, the same saturation in both is a note with both values. With no brand tokens, compare the primary variable in `page.tokens.root_variables` on the light entry and on the dark entry, then the same filled element in the two shots. The same value in both themes is then a finding with both values and the designer step. A primary that fails contrast on the dark base is a finding with its `contrast` from `page.low_contrast`. Method `dark-mode-design: saturation`.

Size steps, from `visual-hierarchy`. Body is eyes.

- The designer step is 1.5 times the size of the level below. Read `page.tokens.type_steps`. Each entry gives a heading level, the next level on the page, both sizes as `from_px` and `to_px`, and `ratio`. Body text size is `page.tokens.body_px`. Compare with the scale in `tokens_css` and `DESIGN.md` first, then each rival's `type_steps`. Two levels closer than the brand's own step are a finding with the sizes and the ratio. With no brand scale, compare the rivals, and the 1.5 is a note beside the number. With no brand scale and no rival, a `ratio` under 1.5 is a finding with both sizes, the ratio, and the designer step. Without `page.tokens`, read the computed font size of the title, one section heading, and body text, and mark the evidence `inferred`. Method `visual-hierarchy: size step`.

Token adoption, from `design-token-audit`. Body is eyes.

- When `site-tokens.json` is in the run folder, match its colors, fonts, radii, and spacing values to the tokens in `tokens_css`. Report the share that match, by category, and list the values that match none. List tokens that hold one value under two names, and tokens declared in `:root` that no value uses. This extends the drift count above. Report the share as a number and never as a pass line. Without the file, write "adoption share not measured". Method `design-token-audit: adoption share`.

Zoom, forced colors, and reduced motion, from `accessibility-test-plan`. Body is eyes. Read each pass when the runner records it. When it does not, write "not run". These passes add to the axe results and do not replace them.

- Zoom. Read `page.zoom` for the 200 and 400 percent passes. Text stays readable, controls stay reachable, and the page does not scroll sideways. Cite the zoom level, any screenshot the pass saved, and the text or control that is cut off. Method `accessibility-test-plan: zoom`.
- On a phone the runner keeps the viewport at 320 px, the floor WCAG 1.4.10 asks for, so both zoom entries show `floored: true` and an `applied_percent` near 117. Cite `applied_percent`, never "400 percent", for a phone.
- Forced colors. Read `page.forced_colors`. Every control keeps a visible edge, and the focus ring shows. An icon or a border that vanishes is a finding. Cite any screenshot the pass saved. Method `accessibility-test-plan: forced colors`.
- Reduced motion. Read `page.reduced_motion`. Motion that moves content, such as parallax or autoplay, should stop or turn into a fade, and the change itself must still show. Motion that still runs under the pass is a finding, and so is a change that no longer shows. Cite the field and the element. Method `accessibility-test-plan: reduced motion`.
- The runner does not run a screen reader. Write the screen reader check under what you could not verify.

Color checks. Body is eyes. Read the first-screen shot and the full-page shots in the light entry. Compare the brand's palette in `tokens_css` first, then each rival's first screen. The 60-30-10 split is a comparison value and never a pass line. With no brand tokens and no rival, compare with 60-30-10 and say "no brand tokens".

- One loud color and two quiet ones. Name the colors on the first screen. The brand's primary and accent tokens say which color is loud. With no brand tokens, the loud color is the primary variable in `page.tokens.root_variables`, else the most saturated fill. A second loud color that fills area is a finding with the shot. Method `color-checks: one loud`.
- Dark, middle, and light by value. The three colors differ by value and not only by hue. Gray the first-screen shot with the gray step above. The three must land on three gray levels you can tell apart. Two that merge are a finding. Method `color-checks: value`.
- The loud color takes the least area. The split for the dominant, second, and loud color is 60-30-10. Read `page.tokens.first_screen.fills` and `page.tokens.whole_page.fills` on the light entry. Each is the share of sampled cells a fill color covers, so it is area. A fixed bar counts once per screen in `whole_page`. A loud color can be absent from the first screen and still fill most of the page, so read both. Without `page.tokens`, read the first-screen shares in `site-tokens.json` when it is in the run folder. Else count the pixel share of each color in the first-screen shot and mark the evidence `inferred`. A loud color with more area than either quiet color, on the first screen or on the whole page, is a finding. Cite the three shares and say which of the two. Method `color-checks: area`.

Stability and surfaces, from `loading-states` and `visual-hierarchy`. Body is eyes. Compare the brand's tokens first, then each rival, then the designer values. With no brand tokens and no rival, say "no brand tokens". When the runner records `page.ux_facts`, read the fields named below.

- Visual stability. The benchmarks are `cls` of 0.1 or less good and over 0.25 poor. Compare with each rival's `cls` first. Read `page.ux_facts.unsized_media`, the visible `img`, `video`, and `iframe` with no width and height, `aspect-ratio`, or min-height. Content inserted above a tap target is a finding with both shots. A CSS animation on `top`, `height`, or `margin` and not `transform` or `opacity` is a finding, read from the source and marked `inferred` with a shot. Method `loading-states: layout shift`.
- Tabular numbers. Prices, counters, timers, and chunked codes with no `font-variant-numeric: tabular-nums` jitter sideways as they change. Read the computed style and the source. Method `visual-hierarchy: tabular numerals`.
- Scrim. An open modal dialog needs a dimming scrim, about 32 percent black in light and 60 to 75 percent in dark so dark surfaces still separate, and a locked page scroll. A menu, popover, or toast never places a blocking scrim. Read both theme shots. Method `visual-hierarchy: scrim`.
- Sticky headers. Read `page.ux_facts.transparent_sticky` and `full_shot`. A sticky section or page header with `position: sticky` and no solid background lets scrolled rows bleed through. Method `visual-hierarchy: sticky surface`.

A brand with no tokens and no kit has no yardstick. If the user supplies a reference kit, compare with its `tokens.css` and name the kit. Otherwise record that no comparison kit was available.

For exact rules, call `better-typography`, `better-colors`, and `better-layout`.
