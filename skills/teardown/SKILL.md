---
name: teardown
description: "Use when the user names real sites, rivals, or URLs and wants them torn down before a design or a plan decision. Triggers on \"teardown\", \"tear down these sites\", \"how do these sites frame the offer\", \"compare their hero, proof, CTA, and pricing\", \"visual only\", \"copy only\", or \"map it onto my picks\". Captures each site's nav, hero, offer, proof, CTA, and pricing as cropped screenshots plus the words verbatim, builds the pick page, writes a copy teardown, and maps the findings onto open picks in a named plan."
license: MIT
compatibility: "Requires Node.js 22.12+, Python 3, and Chromium."
metadata:
  author: "David Ancor"
  version: "0.10.0"
---

# teardown

Resolve `FRONT_END_ROOT` before running commands. Use the checkout two levels above this `SKILL.md` directory if it contains `scripts/package.json`. When the skill was copied by an installer, use the retained front-end-agent checkout. Set `FRONT_END_ROOT` to that absolute path and run commands from the project under review.

The named sites, section by section, on one page. The `references` skill pulls generic examples from Mobbin. This skill takes the exact sites the user names and reads what they show and what they say.

Six sections per site: `nav`, `hero`, `offer`, `proof`, `cta`, `pricing`. The offer is how the site frames what it sells. The proof is numbers, logos, cases, or quotes. Pricing often lives on its own page.

## Input

The user gives a list of sites. Each site gets a scope:

| Scope | What is captured |
|---|---|
| `full` | Cropped screenshot and the words, the default |
| `visual` | Cropped screenshot only |
| `copy` | The words only, no screenshot. Use it when the user says "content only" |

The list should hold one site from another field that does the same job, such as a loan calculator beside pricing calculators. When the user names none, carry on with the named sites and say in one line that none came from another field. Never guess a domain. Direct rivals often share the same weak pattern, and a site from another field shows a different one.

A plan path is optional. With a plan, the findings map onto its open decisions: a picks table, numbered rulings, or open questions.

## Steps

1. Pick the folder. A brand is optional, so never stop to register one.
   - The user names a brand, or the current repo matches a `repo` in `brands.json`: resolve it with the `brand` skill. Use `<kit or design_system>/references/teardown-<YYYY-MM-DD>/`, the first of the two that is set.
   - A brand with neither set, or a repo with no brand: use `<repo root>/.verify/front-end/teardown-<YYYY-MM-DD>/`. The repo root is `git rev-parse --show-toplevel`.
   - Not in a repo: use `teardown-<YYYY-MM-DD>/` in the current folder.

   Create the folder. A second run the same day gets a `-2` suffix. Say the folder in one line.
2. Find each site's address. Use the URL the user gave. With only a name, search for the official site and confirm the page title names the company. Never guess a domain.
3. Read each page's blocks:

```bash
node "${FRONT_END_ROOT}/scripts/teardown.js" --outline "<url>"
```

It prints one line per block, top to bottom: `selector`, `y`, `height`, `heading`, the first words, link count, and `price` when the block holds a price. Pick one block per section. When no block fits, set the section to `null`. For pricing, also outline `<url>/pricing` and the nav's pricing link, if there is one.

4. Write `sites.json` in the folder:

```json
{ "sites": [
  { "name": "Distyl", "url": "https://distyl.ai", "scope": "full",
    "sections": { "nav": "header nav", "hero": "#main-content > main > section:nth-of-type(1)", "offer": null, "proof": "#metrics", "cta": "...", "pricing": { "url": "https://distyl.ai/pricing", "selector": "main" } } }
] }
```

5. Capture:

```bash
node "${FRONT_END_ROOT}/scripts/teardown.js" "<folder>/sites.json" --out "<folder>"
```

Per site it writes `<n>-<site>/<section>.png`, `<section>.txt`, and `page.md`, the whole page as markdown. It also writes `manifest.json` for the pick page and `copy.json` with every section's words, URL, and selector. A missing selector is recorded as `selector not found`, never as a failure. Open each `.png` and check it shows the section. Fix the selector and rerun when a crop is wrong.

6. Write `teardown-<YYYY-MM-DD>.md` in the folder. Write `(other field)` after the name of the site from another field in every table and block. A count of direct rivals then never includes it. One table per section, one row per site: the words verbatim from `<section>.txt`, the URL, and one line on what the section does. The pricing table adds a `choices` column. It names which option loads selected, from `choices` on that pricing row (`groups`, `marked`, and any item with `checked` true). A rival default is reference. It is never proof that visitors want it. A site with no public pricing says "no public pricing". That is a finding. Then one block per site: what to borrow, what to avoid. Read `page.md` for anything the six sections missed, such as a guarantee or a process.
7. With a plan, write `picks-map-<YYYY-MM-DD>.md`. Read the plan's open decisions, whatever the plan calls them. One row per decision: which sites bear on it, which option their evidence supports, the quote, the URL. A decision no site touches says "no evidence". The map informs. It never rules, and it never edits the plan.
8. Build the pick page from the sites with screenshots and open it:

```bash
python3 "${FRONT_END_ROOT}/scripts/pick-page.py" "<folder>/manifest.json" "<folder>/pick.html" --title "<brand> teardown"
python3 -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).resolve().as_uri())' "<folder>/pick.html"
```

The number on each card is the site, so "hero 2 4" means the heroes of sites 2 and 4.

9. Ask one line: which sections to keep. On the answer, write `picks.json` and `picks.md` in the shape the `references` skill uses, so the `design` skill reads them unchanged when the folder sits under a brand's `references/`. Add the verbatim copy to each picked block when the site's scope includes copy.

## Rules

- Quote copy word for word from the `.txt` files. Never paraphrase a rival's headline in a table.
- Cite the URL every time a site is named in chat.
- The script never clicks and blocks analytics. It hides cookie and consent banners with CSS before each shot, so no consent is given. Note in the teardown which sites show a banner, since a visitor sees it.
- Reference use only. Never place a rival's image or words on a shipped page.
- Keep every capture. A second pull of a changed site is a different teardown.

## When a site will not load

The script records the error in `copy.json` and carries on with the other sites. It exits 1 when any site failed. Say which site stopped and why, in one line. For a site that blocks a headless browser, open it in the session browser and save the sections with its screenshot tool into the same folder names.
