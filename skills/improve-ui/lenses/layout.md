# layout

Whether the screen looks broken. Edges, wrap, tiles, and alignment.

Reads: each window's `layout` facts `edge_tight`, `fixed_wrap`, `lone_tile`, `uneven_row`, `orphan_word`, `mixed_widths`, `tall_bar`, and `unlabeled_progress`, and that window's `shot` and `full_shot`.

Answers:

- "Does this screen look broken?"
- "What is touching, wrapping, or sitting alone?"

Rules:

- Each entry in a window's `layout` is a finding. Put the measured values in `measured` evidence. Name the fact and the values.
- Open every window's `shot` and `full_shot` and check both, even when `layout` is empty. `full_shot` shows the whole content block, including what sits above or below the viewport.
- Write `<run-dir>/methods/layout-checklist.md`. One table per window, ours only. One row per check in the list below. Each row says `yes, F-code` or `no`, and names the shot it was read from. A window with no table fails the lens.
- The checks are: text touching an edge, a label wrapping in a fixed box, a lone tile, uneven tiles in a row, a one-word last line, two button widths in one card, a heading present on some steps and absent on others, a bar or label that wraps to three lines, a progress indicator with no label.
- A screenshot defect with no ledger fact still counts. Its evidence is the screenshot path.
- Text touching an edge follows `better-layout`, section "Inset buttons from the edges".
- A label wrapping in a fixed box, a one-word last line, a bar or label that wraps to three lines, and `tall_bar` follow `better-layout`, section "Plan for growth and clipping".
- A lone tile, uneven tiles in a row, and two button widths in one card follow `better-layout`, section "Align to shared edges".
- A heading present on some steps and absent on others follows `better-layout`, section "Order by importance".
- A progress indicator with no label and `unlabeled_progress` follow `better-layout`, section "Hint at hidden content".
- Every finding from this lens has body `eyes` and method `heuristic-evaluation: 8 aesthetic and minimalist design`.
