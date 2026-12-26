---
name: references
description: "Use when a page type needs real-world inspiration before design or build, when the user asks for references, examples, or \"what do good pricing pages look like\", when a brand has no reference set yet, when a review needs the rivals walked screen by screen as the same visitor, or when the design skill needs something to compare against."
license: MIT
compatibility: "Requires Node.js 22.12+, Python 3, and Chromium for local captures. Mobbin is optional."
metadata:
  author: "David Ancor"
  version: "0.13.0"
---

# references

Resolve `FRONT_END_ROOT` before running commands. Use the checkout two levels above this `SKILL.md` directory if it contains `scripts/package.json`. When the skill was copied by an installer, use the retained front-end-agent checkout. Set `FRONT_END_ROOT` to that absolute path and run commands from the project under review.

Six real sections or screens from Mobbin for one page type, on one page, and the user says which to keep. The picks live with the brand and feed the design and kit skills.

Without references the model drifts to the average of its training data. Two real pages lift the output more than any instruction.

## Steps

1. Resolve the brand with the `brand` skill. References live at `<kit or design_system>/references/<page-type>/`. Create the folder.
2. One Mobbin query per page type. Use `search_sections` for website sections such as hero, pricing, footer, testimonials. Use `search_screens` for app screens, web or iOS. Use `search_flows` for multi-step journeys such as onboarding or checkout. Set `limit` to 6, `mode` to deep, `output_destination` to `reference_library`.
3. Write the query as one section in plain words: the elements and how they relate. Good: "pricing section with three plan cards, a highlighted recommended plan, and a monthly yearly toggle". Bad: "modern clean pricing". Name an app to filter to it.
4. Download every `image_url` with `curl -sSL` right away. The links expire after thirty days. Name files `<group>-<n>-<site>.webp`. Write `manifest.json`, one row per image: `group`, `n`, `file`, `caption` (the site name), `url` (the `mobbin_url`).
5. Build the pick page and open it:

```bash
python3 "${FRONT_END_ROOT}/scripts/pick-page.py" manifest.json pick.html --title "<brand> <page-type> references"
python3 -c 'from pathlib import Path; import sys; print(Path(sys.argv[1]).resolve().as_uri())' pick.html
```

6. Ask one line: which to keep. Example answer: "hero 2 4, pricing 1".
7. On the answer, write `picks.json` with the chosen rows and the user's reason when given. Then write `picks.md`, one short block per pick: layout shape, column count, type scale guess, number of colors, spacing rhythm, what to borrow. That block is what the design skill reads.

## Rules

- Cite every screen with its `mobbin_url` when you mention it in chat.
- Reference use only. Never place a Mobbin image on a shipped page.
- Mobbin allows sixty calls a minute. Six results per query is enough.
- Keep all downloaded images. Disk is cheap, a second pull is not.

## Walk the rivals

Screens alone miss what a rival asks, in what order, and what it costs. For the stop under review, walk each rival as the same visitor, through the same runner.

1. Take the rival URLs from a saved set under `<kit or design_system>/references/`, or ask the user for them. The brand pack's `competitors` key holds Instagram handles, not URLs. Use it only to name rivals to ask about. A rival needs a page that does the same job, such as a calculator for a calculator. To find the rival page that matches the stop, crawl its site once with `node "${FRONT_END_ROOT}/scripts/site-map.js" <rival-url> --out <run-dir>/rivals/<name>/site-map --depth 1` and pick the page from `site-map.json`.

   Include one rival from another field that does the same job, such as a loan calculator for a dose calculator. Ask the user for its URL. Never guess a domain. Direct rivals often share the same weak pattern. A rival from another field shows a different one.
2. Open the rival page once in the session browser and read its control names. Write one experience per rival under `<verify skill>/rivals/<rival>-<visitor>.json`, with `site` set to the rival's name and `visitor` the same as on our walk. Give each step the `window` name of our matching step, such as `dose` or `result`, so the journey page pairs them. Its `status` stays `proposed`.
3. Run it into the review's run folder, phone first:

```bash
node "${FRONT_END_ROOT}/scripts/experience.js" "<verify skill>/rivals/<file>.json" --base "https://<rival domain>" --out "<run-dir>/rivals" --sizes phone
```

The runner blocks analytics on a live site and never presses a submit control, so a rival's lead form is opened, never sent.

4. `map-page.js` reads every ledger under `<run-dir>/rivals/` and shows each rival window beside ours at the same step.
5. For each rival, write one line in `<run-dir>/rivals/notes.md`: what to borrow, what to avoid, and the result headline word for word. Start the line of the rival from another field with `other field`, so a count of direct rivals never includes it. Its taps and keys come from its ledger like any other rival.

A rival walk that fails at a step still keeps its windows up to there. Say where it stopped. Cite the rival's URL when you name it in chat.

## When called for a problem, not a page type

`design` calls this skill with one picked problem. Query for the pattern that solves it, for example "calculator result with one clear next-step button below it". Use `search_flows` when the problem is the number of steps. A flow's count is screens, never clicks. Say so when you cite it.

## When Mobbin is not connected

Register `https://api.mobbin.com/mcp` as an HTTP MCP server in the current client and authenticate there. While it is unavailable, look for a saved set in the brand kit’s `references/` directory whose manifest has the page type. With none, ask the user for two URLs and capture each with `node "${FRONT_END_ROOT}/scripts/shot.js" <url> <file>.png --viewport-only`. Continue from step 5 with those.
