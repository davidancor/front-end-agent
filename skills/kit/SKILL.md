---
name: kit
description: "Use when a brand has no design kit, when its tokens live only in an exported design folder or on a live site, when DESIGN.md is missing, or when the user says \"design system\", \"design kit\", \"tokens\", or \"theme\" for a brand."
license: MIT
compatibility: "Requires Node.js 22.12+, Python 3, and Chromium for live capture and proof."
metadata:
  author: "David Ancor"
  version: "0.11.0"
---

# kit

Resolve `FRONT_END_ROOT` before running commands. Use the checkout two levels above this `SKILL.md` directory if it contains `scripts/package.json`. When the skill was copied by an installer, use the retained front-end-agent checkout. Set `FRONT_END_ROOT` to that absolute path and run commands from the project under review.

Builds the design kit for one brand, six files in a fixed shape. It lands in the brand's `design_system` folder when the registry has one, else at `<repo>/design-system/`. The shape is the OpenDesign design-system contract. The schema lives in `references/kit-schema/`, a complete example in `references/example-vercel/`. Read `references/kit-schema/AGENTS.md` before the first kit.

## The six files

| File | Holds | Edited by |
|---|---|---|
| `tokens.css` | every color, font, size, space, radius, shadow, motion value as a CSS variable, both themes | humans and this skill |
| `DESIGN.md` | YAML front matter with the core tokens, then the rules in prose | this skill |
| `tailwind-v4.css` | the Tailwind `@theme` block, derived from the tokens | generated only |
| `design-tokens.json` | the same tokens in the W3C design token format, the `od-design-tokens/v1` shape OpenDesign reads | generated only |
| `components.html` | every core component in every state, loading `tokens.css` | this skill |
| `manifest.json` | id, name, version, file list, per `kit-schema/manifest.schema.ts` | this skill |

Beside them: `references/`, `mockups/`, `decisions.md`, `direction-<page-type>.md` from the other skills. This skill adds `specs/` and `token-audit-<date>.md`.

## Pick the starting point

| What exists | Start |
|---|---|
| `kit` set in brands.json | refresh: re-read tokens, regenerate the two derived files, re-render components |
| `theme_css` set, or the app compiles its own tokens | from the app: read the app's theme file and its components for every value, the export's `README.md` or `SKILL.md` for the rules. `tokens.css` imports the app's token file and binds every contract name onto the app's names as an alias. The app does not change |
| `design_system` folder with `colors_and_type.css` | from export: read that file and the folder's `SKILL.md` or `README.md` for the rules |
| only a live `domain` | from site: run `node "${FRONT_END_ROOT}/scripts/site-tokens.js" "<url>" --out "<repo>/.verify/front-end/<date>/site-tokens"`. It writes `site-tokens.json`, viewport PNGs, and `page.md`. Exit 2 means a usage error or a failed load, so read the error. Run `create-design-md` on the URL for the prose. Take computed colors, fonts by role, radii, spacing, and `:root` variables from `site-tokens.json` |
| nothing | from scratch: run the `design` skill first, then derive tokens from the chosen mockup and the direction note |

## Steps

1. Resolve the brand with the `brand` skill. Choose the starting point from the table. The kit folder is the brand's `design_system` folder when the registry has one, else create `<repo>/design-system/`. Never delete or move the existing export folder.
2. Write `tokens.css` first. Variable names follow `references/kit-schema/defaults.css`. Light values on `:root`, dark values under `[data-theme="dark"]` and `prefers-color-scheme: dark`. Fonts: reference the files in the export's `fonts/` folder or the installed web font, never a font the brand does not own. When the app already ships its own token names, keep them as the values and declare every contract name as an alias, `--bg: var(--paper)`. The app is the source of truth: where the export and the app disagree, record the app's value with a comment naming the file. From site, every value comes from `site-tokens.json`. A contract token the site does not show, such as a motion or status token, takes its fallback from `references/kit-schema/defaults.css`, or an alias to a sibling token as `references/kit-schema/AGENTS.md` describes. Say which in a comment. Where neither exists, write `[TBD]` in a comment and ask. Never guess one.
3. Generate `tailwind-v4.css`, an `@theme` block that maps each token to a Tailwind name. Generate `design-tokens.json` in the `od-design-tokens/v1` shape of `references/example-vercel/design-tokens.json`: one entry per token with `name`, `value`, `type`, and `layer`. Both files say "generated from tokens.css" in a comment on line one.
4. Write `DESIGN.md`. Front matter: `name`, `colors`, `typography`, `rounded`, `spacing`, as illustrated in `references/example-vercel/DESIGN.md`. Sections, in order: theme and atmosphere, color roles in both themes, typography, spacing and layout, components, motion, banned patterns, dark mode notes, principles. Prose states a rule and the token that enforces it.

   Write the principles section as [principles.md](principles.md) says. Each principle has six fields and names its evidence.
5. Write `components.html`. One self-contained page, a theme toggle at the top, then: buttons primary, secondary, ghost, destructive. Input, select, checkbox, switch. Card, badge, alert, table row, nav bar, empty state. Each in default, hover, focus, disabled, and where it applies loading and error. Mark each block with `data-component="<name>"`. Then write one spec sheet for each block, in the shape of [spec-sheet.md](spec-sheet.md), and save it as `<kit>/specs/<name>.md`.
6. Write `manifest.json` per the schema. Version starts at `1.0.0`.
7. Proof. Serve the kit folder with `python3 -m http.server 8787 --bind 127.0.0.1 --directory "<kit>"` and capture `components.html` four times: dark and light, 1280 and 375, with `node "${FRONT_END_ROOT}/scripts/shot.js" http://127.0.0.1:8787/components.html <repo>/.verify/front-end/<date>/kit-<theme>-<width>.png --selector "[data-component]" --regex "."`. Stop the server. Put the four images on one page with `scripts/pick-page.py` and open it.
8. If the user works in Open Design, link the kit with `bash "${FRONT_END_ROOT}/scripts/od-link.sh" "<kit>" <brand>`. Set `FRONT_END_OPEN_DESIGN_SYSTEMS` to the app's `design-systems/` data directory when using a non-default location or an OS other than macOS. The script creates a symlink and writes `metadata.json` with published status and agent-managed artifact mode. Commit that file so the kit appears in the picker. The app's Draft toggle and Edit with agent rewrite `DESIGN.md` and generated files in the source kit.
9. Resolve the registry in this order: the file named by `FRONT_END_BRANDS` when set, `./brands.json` in the project working directory, then `~/.config/front-end-agent/brands.json`. If an explicit path is missing or unreadable, report it. If neither default exists, copy `brands.example.json` from the checkout to the desired location before registering a brand. Update the resolved file with the kit folder, new `design_md` path, and compiled `theme_css` path when one exists.
10. Guard. When the repo has an adherence lint such as `_adherence.oxlintrc.json`, point it at the new tokens. Otherwise add `design-system/README.md` with one rule: no raw hex in app code, tokens only.
11. Token audit. Run the audit in [token-audit.md](token-audit.md) and save it as `<kit>/token-audit-<YYYY-MM-DD>.md`. Put its adoption share, redundant tokens, unused tokens, and hard-coded values in the report.

## Rules

- Quote every path. Export folders contain spaces.
- One source of truth. Values live once: in `tokens.css`, or in the app's token file that `tokens.css` imports. The other five files reference or derive.
- The app is the source of truth. The kit describes what ships. Drift between the export's docs and the app goes in the report, never silently into the kit.
- A kit without `components.html` rendered in both themes is not done.
- Ask nothing the export already answers. Read the export's own docs first.
