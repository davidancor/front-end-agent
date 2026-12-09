# layout

Whether the screen looks broken. Edges, wrap, tiles, and alignment.

Reads: when the runner records `page.ux_facts`, `unsnapped_carousels`, `deep_boxes`, and `label_proximity`. Each window's `layout` facts `edge_tight`, `fixed_wrap`, `lone_tile`, `uneven_row`, `orphan_word`, `mixed_widths`, `tall_bar`, and `unlabeled_progress`, and that window's `shot` and `full_shot`.

Answers:

- "Does this screen look broken?"
- "What is touching, wrapping, or sitting alone?"

Rules:

- Each entry in a window's `layout` is a finding. Put the measured values in `measured` evidence. Name the fact and the values.
- Open every window's `shot` and `full_shot` and check both, even when `layout` is empty. `full_shot` shows the whole content block, including what sits above or below the viewport.
- Write `<run-dir>/methods/layout-checklist.md`. One table per window, ours only. One row per check in the list below. Each row says `yes, F-code` or `no`, and names the shot it was read from. A window with no table fails the lens.
- The checks are: text touching an edge, a label wrapping in a fixed box, a lone tile, uneven tiles in a row, a one-word last line, two button widths in one card, a heading present on some steps and absent on others, a bar or label that wraps to three lines, a progress indicator with no label, a card row that ends flush, a box in a box in a box, and a label closer to the field above than to its own field.
- A screenshot defect with no ledger fact still counts. Its evidence is the screenshot path.
- Text touching an edge follows `better-layout`, section "Inset buttons from the edges".
- A label wrapping in a fixed box, a one-word last line, a bar or label that wraps to three lines, and `tall_bar` follow `better-layout`, section "Plan for growth and clipping".
- A lone tile, uneven tiles in a row, and two button widths in one card follow `better-layout`, section "Align to shared edges".
- A heading present on some steps and absent on others follows `better-layout`, section "Order by importance".
- A progress indicator with no label and `unlabeled_progress` follow `better-layout`, section "Hint at hidden content".
- Every finding from this lens has body `eyes` and method `heuristic-evaluation: 8 aesthetic and minimalist design`.
- Illusion of completeness. A horizontal card row that ends flush with its container, such as 3.0 whole cards with no cut card of about 0.5 peeking in, or a row hidden by a fade gradient and not a clean cut edge, looks finished. Read `page.ux_facts.unsnapped_carousels` and its `peeks` value, and the shot. A vertical section that ends flush at the fold also looks finished. Check `full_shot`. Compare with each rival's row first.
- Common region. More than two levels of bordered or filled boxes nested is a finding. Read `page.ux_facts.deep_boxes` and the shot. So is card inner padding smaller than the gap between cards.
- Proximity. Spacing inside a group that is over half the spacing between groups, such as 4 to 8 px inside and 24 to 32 px between, is a finding. A field `<label>` closer to the control above than to its own input is a finding. Read `page.ux_facts.label_proximity` and the shot.
