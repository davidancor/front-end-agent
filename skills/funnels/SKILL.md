---
name: funnels
description: "Use first in any repo before a UI or UX review, and when the user says \"map <brand>\", \"set up <brand>\", \"what are the funnels\", \"add a funnel\", or \"customer journey\". Builds and maintains the repo's map: every user experience funnel, its stages, the data that counts each stage, and a runnable walk for each stage, saved in the repo's verify skill."
license: MIT
compatibility: "Requires Node.js 22.12+ and Chromium for browser walks."
metadata:
  author: "David Ancor"
  version: "0.13.0"
---

# funnels

Resolve `FRONT_END_ROOT` before running commands. Use the checkout two levels above this `SKILL.md` directory if it contains `scripts/package.json`. When the skill was copied by an installer, use the retained front-end-agent checkout. Set `FRONT_END_ROOT` to that absolute path and run commands from the project under review.

The map of one repo: every user experience funnel, stage by stage, with real numbers and a real walk. Build it once per repo, before any review. Every review reads it. A repo with no map gets its map first.

## The five parts

| Part | Comes from | Saved in |
|---|---|---|
| The customer | The brand: its value map and its `Audience` section. Read it, do not rewrite it | `<verify skill>/funnels/customer.json`, a short copy for the page |
| The funnels | The brand pack's `cta` and events, the site's routes, the verify skill's feature map | `<verify skill>/funnels/<name>.json` |
| The numbers | The brand pack's `measure` block, with one instruction file per source | the run folder, `stage-data.json` |
| The walks | One or more experience files per stage | `<verify skill>/experiences/<name>.json` |
| The yardstick | The brand's tokens, kit, and `DESIGN.md` | already in the brand |

## Steps

1. Resolve the brand with the `brand` skill. It hands over the repo, the verify skill folder when one exists, the saved map, the brand pack, the value map, and the write scope.
2. The customer. Read the value map and the `Audience` section the `brand` skill handed over. Copy who they are and what hurts them into `customer.json`, in the shape [journey-page.md](journey-page.md) gives, and name the source. When the brand has neither, draft the customer from the data and the recordings. Mark every line `proposed` and name its evidence.

   A drafted customer has one primary visitor type, the one the design must satisfy first. Write it first in `who` and give the reason after it, with its evidence, such as door counts in `stage-data.json` or a named recording. Describe each type by what it does on the site, never by age or job alone. List the other types in `<brand>.customer.md` as secondary. With no evidence for the pick, say the pick is open and let the owner rule on the journey page.
3. The funnels. Start from the real pages. Use the address from "The address to walk" below and run:

```bash
node "${FRONT_END_ROOT}/scripts/site-map.js" "<url>" --out "<run-dir>/site-map" --draft-experiences
```

   It writes `site-map.json` and `site-map.mmd`, and drafts walks. Exit 1 means a page failed to load. Name each such page in the report. Every draft keeps `status` `proposed` until the user approves the map. Use the drafts as the start of step 5.

   The crawl stops at the sign-in. For a Next.js App Router repo, list every page from the source too. Add `--funnels "<verify skill>/funnels"` when the repo has saved funnels:

```bash
node "${FRONT_END_ROOT}/scripts/route-map.js" "<repo>" --out "<run-dir>/route-map"
```

   Read `route-map.json` by [route-map.md](route-map.md). It turns the list into journeys to map and walks to write. Exit 2 means the repo has no App Router folder. Say so, and list the pages from the feature map.

   Then read [funnel-map.md](funnel-map.md). List every journey in the repo, one funnel per goal. The list includes the search entry, the offer, and the lead capture, not only the brand's main conversion. Write each as a funnel file that passes `${FRONT_END_ROOT}/scripts/schemas/funnel.schema.json`. Give each funnel a plain `title` and each stage a plain `label`. Write the seven optional stage fields: `goal`, `action`, `place`, `thought`, `mood`, `pain`, `chance`. `thought`, `mood`, and `pain` with no evidence say "no evidence", never an invented line.
4. The numbers. Read [sources/README.md](sources/README.md), then the file for each source the brand has. Write the doors and the numbers for each stage straight into `<run-dir>/stage-data.json`. Pages the owner ruled out of the door rank, such as a careers page, go in `<verify skill>/funnels/doors.json` as `{ "exclude": ["/careers"], "why": "<the owner's words, dated>" }`.

5. The walks. Write at least one experience per stage, with `status` set to `proposed`. Then walk every stage:

```bash
node "${FRONT_END_ROOT}/scripts/experience.js" "<funnel.json>" --base "<url>" --repo "<repo>" --out "<repo>/.verify/front-end"
```

6. The journey page. Read [journey-page.md](journey-page.md) first. It is the template the owner approved, and it lists the plain-language fields the files need. Build the page and open the reported file URL in a browser:

```bash
node "${FRONT_END_ROOT}/scripts/map-page.js" "<run-dir>" --funnels "<funnels dir>" --customer "<customer.json>" --headline "<the one finding sentence>" --open
```

Ask one line: say yes to save this map, or name what to change.

7. Save, only after the user's word. See "The save" below.
8. Report. Name each funnel and its stages, each file saved, and each skill as `ran: steps` or `loaded, not run: reason`.

## Writing an experience

- `expect` states what is right for the visitor. Take it from the brand's rules and the page's purpose. Never copy it from what the code does today.
- `today` records what the page does now. The two never share a field.
- `goal` states the visitor's motive, never the clicks. Write what the visitor wants and why, in the words on the customer card. One goal per experience.
- Compare `goal` with the `name` of each step's `on` target and with the nav labels the page shows. A goal that repeats one tells the walker the path, so rewrite it. "Taps Compare plans" names the control. "A visitor needs to know if the plan fits their budget" gives the motive.
- Each `expect` also says it in plain words for the owner: `should`, and `today_is` when the page does not do it. The journey page shows these, never the patterns.
- A known defect gets an `open` code. The run stays green and lists it.
- Add one `cases` step for each input field: empty, too low, too high, negative, decimal. Every input field needs one somewhere in its stage. The loader guard in `${FRONT_END_ROOT}/scripts/lib/load.js` enforces it, so read the guard before you set `approved`.
- Find elements by role and visible name. Use a CSS selector only when no role and name exist, or when an interface contract pins a plain `data-testid` token such as `[data-testid="<token>"]` alongside a human `label`. A selector that matches a header link on desktop and a body button on a phone walks two different things. Name the one you mean.
- Optional stage trace fields (`story_ids`, `use_case_ids`, `tr_ids`, `interface_contract`, `verification_pack`) and optional experience `trace` objects preserve links back to design contracts without changing public-site walks.
- Patterns ignore case and are tested against the text the visitor sees. JavaScript has no inline flags, so never write `(?i)`.
- A stage inside an app starts with a `setup` step that signs in with the account the verify skill names.
- A step that exists on one size only takes `"only": "phone"` or `"only": "desktop"`. A phone nav often needs one more click, on its menu button.
- The schema is `${FRONT_END_ROOT}/scripts/schemas/experience.schema.json`. The runner rejects a file that breaks it, before Chrome opens.

## The address to walk

- A review of the live site walks `https://<domain>`. The runner blocks analytics there, and it never presses a submit button unless the file says `allow_submit`.
- A local walk uses the address in the verify skill's Launch section, after the app is started the way that section says. Never guess a port, and never drive a server this run did not start.

## The save

1. When the repo has no verify skill, create one here. Create a `verify-<brand>/SKILL.md` in the project’s skill directory configured in the current client (for example `<repo>/.agents/skills/`) with the app launch command, port, and readiness check, then add `funnels/` and `experiences/` as they are saved.
2. Copy each approved funnel file to `<verify skill>/funnels/` and each approved experience to `<verify skill>/experiences/`. Set `status` to `approved` only on what the user approved.
3. Write the totals of this run into each experience as `budget.baseline`.
4. A data source the brand pack does not hold goes in `<verify skill>/funnels/sources.json` as `{ "type", "id" }`.
   `doors.json` is saved beside it.
5. Add one line per funnel under a "Funnels" heading in `<verify skill>/features/README.md`. In a feature file that walks the same page, point at the experience file. Do not repeat its steps there.
6. `customer.json` is saved in `<verify skill>/funnels/`. A customer you drafted, because the brand had none, is also saved beside the brand pack as `<brand>.customer.md`, only after the user approved it on the journey page.
7. Commit the saved files with explicit paths. Never `git add -A`.

## After the first map

- A new funnel or a new experience follows the same steps for that one item. The runner reads the whole folder, so a saved file is picked up on every later run.
- After a page changes, `verify-ui` runs the saved experiences again. A `drifted` result needs the user's ruling: the page is wrong, or the expectation is.

## Rules

- Product source is read-only. Writable: the verify skill folder, `<repo>/.verify/front-end/`, and the brand pack folder for a drafted customer.
- No evidence means the cell says "no evidence". Never invent what a customer thinks or feels.
- Every number keeps its unit and its dates. Never compare sessions with events.
- Every user decision is one page in Chrome and one word back.
