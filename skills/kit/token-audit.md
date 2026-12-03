# Token audit

Compares the repo's styles with the kit's `tokens.css`. Save the report as `<kit>/token-audit-<YYYY-MM-DD>.md`. The audit writes that report and nothing else. It never edits product source.

## What it reads

- `tokens.css` in the kit.
- The repo's style files and the style source of its components. Skip `node_modules`, build output, and the kit folder.
- `site-tokens.json`, when the repo has a live site. When it is missing, run `node "${FRONT_END_ROOT}/scripts/site-tokens.js" "<url>" --out "<repo>/.verify/front-end/<date>/site-tokens"`. It holds the colors, radii, and spacing the live site renders.

## Steps

1. Inventory every color, font size, space, radius, shadow, and duration value in the style files, with its file and line.
2. Match each value to a `tokens.css` variable by value. A `var(--name)` reference counts as using that token.
3. Flag every value that matches no token. It is hard-coded.
4. List each color, radius, and space in `site-tokens.json` that `tokens.css` does not hold. For a kit built from the site this list should be empty. A value on it means the kit missed one.

## The report

Four lists, each with its counts written as a fraction, never a bare percent.

- Adoption share. For each category and in total: `<n> of <m> color declarations use a token`.
- Redundant tokens. Groups of tokens that hold the same value.
- Unused tokens. Tokens no style file references.
- Hard-coded values. Each with its file and line and the nearest token, ordered by how often the value appears. Color and spacing come first.

A hard-coded color that is close to a token but not equal to it is a near-duplicate shade. It is a finding for the eyes, because the visitor sees two shades of one thing. Every other row is cleanup for the maintainer and is not a review finding.
