# charts

Four checks for a page that draws a chart, and for every dashboard. `lenses/comfort.md` sends a page here when `page.charts` has entries.

Reads: `page.charts` on the phone and the desktop entry, with `kind`, `width`, `height`, `role`, `has_name`, and `name`. The window `shot` and `full_shot`. `page.markdown_file`, for a table beside the chart. `page.tiny_text` on the phone. The repo source, for axis settings and series colors.

`page.charts` lists up to 10 `svg` or `canvas` elements big enough to be a chart. It records no axis, series, or color. The checks below read the screenshot and the source for those.

Rules. Body is eyes unless the rule names another:

- Bars start at zero. Read the first tick of the value axis in the shot, and `beginAtZero`, `domain`, or `min` in the source. A bar chart whose axis starts above zero makes a small gap look large. Body brain. A line chart may start above zero. Cite the chart `name` and the tick. Method `data-visualization: bars from zero`.
- Label on the chart. Each series or bar carries its name or value beside the mark. A legend that sends the eye back and forth between key and marks is a finding when the marks have room for the label. Cite the chart `name` and the shot. Method `data-visualization: direct labels`.
- Color-blind-safe series. Series must not differ by hue alone, and must not pair red with green alone. Read the series colors in the source. Gray the chart shot with the gray step in [comfort.md](../lenses/comfort.md). Two series that merge in gray need a label, a pattern, or a shape as well. Gray is a proxy for color-blind vision, so mark the evidence `inferred`. Method `data-visualization: color-blind safe`.
- Table on a phone. On the phone entry, read each chart's `width`, the phone `shot`, and `page.tiny_text`. A chart squeezed into the phone width with labels too small to read is a finding. The fix is fewer marks with larger labels, or a table of the same numbers. Look in `page.markdown_file` for that table. Method `data-visualization: phone table`.

A chart with `has_name` false has no text alternative. That is a `better-accessibility` finding and not one of these four.
