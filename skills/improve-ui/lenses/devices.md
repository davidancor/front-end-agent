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

- Scroll snap. Read `page.ux_facts.unsnapped_carousels` when the runner records it, and the CSS source. A horizontal card carousel needs `scroll-snap-type: x mandatory` on the track and `scroll-snap-align: start` or `center` on each card. Add `scroll-snap-stop: always` when each card is a step people should not skip, and step counters or dots by one per card. A vertical scroll container with content taller than the viewport uses `proximity`, never `mandatory`, which leaves mid-card content out of reach. Cite `file:line`. Method `gesture-patterns: scroll snap`.
- Spatial model. Read the source and the walks for direction that stays the same across screens: forward slides in from the right, back leaves to the right in about 350 ms with an edge swipe, a sheet rises from the bottom, a tab switch never slides sideways, and all of it mirrors for right-to-left. Short sticky section headers suit a phone, and a multi-screen alphabetical list gets an index strip on the right edge. Method `gesture-patterns: spatial model`.
- Direct manipulation. While the pointer is down, a dragged item follows the pointer delta 1:1, with `setPointerCapture` and `transform`, and keeps the offset where it was grabbed. There is no spring or lerp lag until release. A multi-item drag moves every selected item on one frame and one path, with no stagger. The single-tap or keyboard alternative is the button path above (WCAG 2.2, 2.5.7). Method `gesture-patterns: direct manipulation`.
- Drag elevation. A grabbed item lifts: `scale` 1.03 to 1.06, a 2 to 4 degree tilt, a deep shadow (a lighter surface in dark mode) within about 150 ms, a visible drop placeholder, and a settle of about 160 ms on release. Method `gesture-patterns: drag elevation`.
- Inertia and rubber band. A custom pan, carousel, or canvas surface decays the release velocity, measured over the last 50 to 100 ms, exponentially with no ease-in, and stretches past an edge with shrinking resistance instead of stopping dead. Method `gesture-patterns: inertia and rubber band`.
- Fling. A bottom sheet closes on distance above 25 percent of its height or on downward speed above 0.4 px/ms that continues from the release velocity, springs back otherwise, and always keeps a visible close button. Method `gesture-patterns: fling`.
- Menu aim. A desktop hover submenu stays open while the cursor moves diagonally inside the safe triangle (`safePolygon`, about 300 ms stop delay). A touch device opens the submenu on tap. Method `gesture-patterns: menu aim`.
- Hit area. A visible icon under 44 px is fine when its padded hit area is at least 44 by 44 pt (Apple) or 48 by 48 dp (Material). Read the padding in the source before you cite the size, as in `brain.md`, Gap.

For exact rules, call `better-accessibility` and `better-layout`.
