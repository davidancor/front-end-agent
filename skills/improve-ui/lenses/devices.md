# devices

The phone against the desktop: what each one makes harder.

Reads: the phone and desktop entries of the same experience side by side: `totals`, each step's `target` size and font size, the flags `small-target`, `zoom-on-focus`, `digits-on-text-keyboard`, `page.small_taps`, `page.header_px`, `page.overflow_x`, `page.tab_order`, `page.jump_links`. The repo source, for gesture code.

Answers:

- "on mobile? on Desktop?"
- "Which menu type would reduce drop off?"

Rules:

- A control under 44 px on a phone is a finding with its size. Under 24 px on a desktop too.
- An input with text under 16 px makes an iPhone zoom the page on focus. That is a finding by itself.
- Digits typed on a text keyboard are a finding: the field needs `inputmode`.
- A sticky header over 15 percent of the phone screen is a finding. Cite its height and the screen height.
- A tab stop hidden under the sticky header is a finding, with the stop's name.
- Horizontal overflow on a phone is a finding with the pixels.
- Read `page.jump_links`. A jump link whose `first_input_in_view` is false lands the customer below the fold. That is a finding. Cite the link's name and `target_top_px`.
- When the phone needs more scroll screens than the desktop to reach the same step, say what could move up on the phone.
- The goal control should sit where a thumb reaches, in the lower half of the phone screen when it is in view.
- For the menu, state what the ledger shows: the links in the first screen, the header's cost, and whether a menu button exists. The `design` step compares menu types with real products.

Gestures, from `gesture-patterns`. Body is hands. The ledger records no gesture handlers, and the saved `content.md` has its scripts removed. The evidence is the repo source, found with grep. With no source to read, write "gestures not read".

- Find every gesture handler: `touchstart`, `touchmove`, `touchend`, `pointerdown`, `pointermove`, `swipe`, `drag`, `longpress`, `contextmenu`, and gesture libraries named in `package.json`. For each one, name the button or menu control that does the same job. A gesture with no such control is a finding. Cite the handler's `file:line`. Look for the control in the window `controls` and in `page.tab_order`. Method `gesture-patterns: button path`.
- Read the constants next to each handler: the distance before a gesture starts, the time that separates a tap from a long press, and any direction lock. The designer values are 10 to 15 px and 500 ms. Compare the brand's other gestures first, then the library default. A value far from them is a note and never a pass line. Cite `file:line`, or write "library default" when the source holds no constant. Method `gesture-patterns: thresholds`.

For exact rules, call `better-accessibility` and `better-layout`.
