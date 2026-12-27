---
name: brand
description: "Resolve a brand id or the current repo to its repo, design system, tokens, DESIGN.md, design kit, brand pack, customer, verify skill, and saved funnel map, or register a new brand. Use first in every front-end task, for \"brand <id>\", \"which brand is this\", \"add a brand\", or whenever a page or repo must be matched to a brand before any design, review, or build work."
license: MIT
compatibility: "Requires local filesystem access to the brand registry and project."
metadata:
  author: "David Ancor"
  version: "0.14.0"
---

# brand

Every other front-end skill calls this one first. It turns a brand id into real paths, checked on disk, so no skill guesses where anything lives. It also hands over what the repo already knows about itself: its verify skill, its funnels, and its customer.

Resolve the registry in this order: the file named by `FRONT_END_BRANDS` when set, `./brands.json` in the project working directory, then `~/.config/front-end-agent/brands.json`. If an explicit path is missing or unreadable, report it. If neither default exists, copy `brands.example.json` from the checkout to the desired location before registering a brand. A review never writes it. Only "Register a new brand" below and the `kit` skill write it. The `_defaults` entry holds Lighthouse thresholds, viewports, and the theme that apply when a brand leaves a field empty.

## Resolve an existing brand

1. Take the id from the argument. With no argument, match the current working directory against each entry's `repo`. With no match, list the ids and ask one question: which brand.
2. Read the entry. For every path field, check that it exists with `ls`. Never report a path you did not check.
3. Fill missing `lighthouse`, `viewports`, and `theme` from `_defaults`.
4. Find what the repo knows about itself. See "From the repo" below.
5. Print one table: field, value, exists.

| Field | Meaning |
|---|---|
| `repo` | The app folder. Evidence is saved under `.verify/front-end/` here |
| `design_system` | The brand kit folder in the OpenDesign shape, an older exported design folder, or wherever the brand keeps its tokens today |
| `tokens_css` | The one file with every color and type value. The source of truth until `kit` exists |
| `theme_css` | The app's own theme file, when the app already compiles tokens |
| `design_md` | The rules in prose with YAML front matter. `null` means the kit skill must write it |
| `kit` | The six-file design kit folder once built. `null` means not built yet |
| `brand_pack` | The marketing brand pack with voice, CTA, events, and measure keys |

6. If `design_system` starts with `RULING`, stop and say which ruling blocks this brand. Do not pick a folder yourself.

## From the repo

These facts live in the repo, not in the registry. Find them on disk every time, so they cannot go stale.

| Hand over | Where to look | When it is missing |
|---|---|---|
| The verify skill | A folder named `verify-*` in the project’s skill directory configured in the current client (for example `<repo>/.agents/skills/`). With several, take the one whose description names this app | Say `none`. Create a `verify-<brand>/SKILL.md` in the project’s skill directory configured in the current client (for example `<repo>/.agents/skills/`) with the app launch command, port, and readiness check, then add `funnels/` and `experiences/` as they are saved. |
| How to start the app | The Launch section of the verify skill's `SKILL.md`: the command, the port, the ready check | Say `none`. Never guess a port |
| The map | `funnels/*.json` and `experiences/*.json` in the verify skill. List each funnel with its stages | Say `no map`. The `funnels` skill builds it first |
| The customer | `value_map` in the brand pack, and the `Audience` section of the repo's brand doc | Say `not in the brand`. The `funnels` skill drafts one for the user's approval |
| The data keys | The `measure` block of the brand pack, plus `funnels/sources.json` in the verify skill | Say `none` |

Read the map and the verify skill's `features/README.md` before any review or design work in the repo.

## The write scope

State this in the table's last row, so no skill reads "read-only" as "write nothing":

- Product source is read-only in a review.
- The verify skill folder and `<repo>/.verify/front-end/` are always writable.
- The registry is read-only in a review. Only "Register a new brand" and the `kit` skill write it.

## Register a new brand

When the id is not in the file, or the user says "new brand":

1. Ask for three things in one message: the brand id, a one-line purpose, and the repo path, or "no repo yet".
2. Append an entry with `name`, the supplied `purpose` and `repo`, and any brand pack path supplied by the user. Set unknown fields to `null`.
3. Print the new entry and say: the kit skill builds the design system next, the references skill pulls inspiration, the funnels skill builds the map.

## Rules

- Paths are absolute. Brand kit folders may contain spaces. Quote every path in shell commands.
- `brands.json` holds where a brand lives. A fact the repo can answer is never copied into it.
- Never create folders or files in the brand repo from this skill. It reads and registers only.
