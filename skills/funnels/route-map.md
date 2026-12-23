# How to read a route map

`scripts/route-map.js` reads the source of a Next.js App Router repo and writes `route-map.json`. It covers the pages behind the sign-in, which `site-map.js` cannot open. It never runs the app.

Everything in it is a place to walk. A finding needs a walk that shows the customer losing time or losing their place. Never paste a check into a review as a finding.

## What it holds

| Key | Meaning |
|---|---|
| `pages` | Every page, its file, what links to it in `linked_from`, and `redirects_to` when the page only passes people on. A shared redirect helper lists all its addresses, so open the page to see which one applies |
| `edges` | Every move between pages. `via` is `link` for a link written on a control, `data` for a name and address a component may draw, `redirect` and `push` for moves the code makes |
| `gate` | The file that sends signed-out people to the sign-in. Its moves are the `edges` with this file in `from` |
| `unresolved` | Moves whose address exists only at run time, with the file and line |
| `checks` | The lists below |

A `*` in a target is a part known only at run time.

## The checks

| Check | Question for the walk |
|---|---|
| `no_way_in` | Can the customer reach this page at all? First look in `unresolved` for a link that may open it. A start page reached from an email or another site belongs here and is fine |
| `extra_hop` | Does the menu still show where the customer is after the redirect? |
| `missing_page` | Does the link open an error page? |
| `new_tab` | Does the first tab show the result when the customer comes back to it? |
| `same_label` | Two controls in one layout share a word and lead to different places. Are both on screen at once, and can the customer tell them apart? |
| `page_without_stage` | Is this page part of a journey nobody mapped, or does no journey need it? |
| `stage_without_walk` | Write this stage's walks first |
| `stage_path_missing` | The saved funnel names a page the repo no longer has. Correct the funnel |

The last three need `--funnels`.

## Moves that lose the customer's place

No check finds these, so read the `edges` for them by hand.

- The gate. When it sends a signed-out person to the sign-in, does the target carry the page they asked for? Walk it with an expired session.
- A move out to another service and back, such as a consent page. Does the return address carry the step they left?
- A step of a guided setup that opens a page of the main app. Is there a way back to that step?

## From the list to journeys

1. Group the pages by the customer's goal, never by menu section. One goal is one funnel, by the rules in [funnel-map.md](funnel-map.md).
2. For each funnel, follow the `edges` from the page the customer starts on to the page that proves the goal. A pair of pages with no edge is a place the customer must find the way alone.
3. Write each stage's exact pages in `paths`. Fill a part such as `[id]` with the fixture's own value.
4. Take the stages in `stage_without_walk` in the order the customer meets them.
