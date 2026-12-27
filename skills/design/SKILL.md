---
name: design
description: "Use when a page, section, or component needs a visual direction before any code is written: a new brand, a new page type, a redesign, \"make it look better\", or build work that has no mockup to match."
license: MIT
compatibility: "Requires Node.js 22.12+, Python 3, and Chromium for HTML mockups."
metadata:
  author: "David Ancor"
  version: "0.15.0"
---

# design

Read the [customer effort rules](../improve-ui/references/customer-effort.md) before judging or changing the interface. Apply the questions before drawing and again after rendering. Show where the main action lands.

Use the plugin root two levels above this skill directory as `FRONT_END_ROOT`. For a copied skill, resolve the retained release checkout. Before any review command, run `node "$FRONT_END_ROOT/scripts/verify-release.js" "$FRONT_END_ROOT" "<absolute loaded SKILL.md>"`. Use the approved manifest for managed installations. Stop on a mismatch. Run commands from the project under review.

Brief, direction, three mockups, one pick. The output is a direction note and one chosen mockup image. Build work must match that image.

## Steps

1. Resolve the brand with the `brand` skill. Read `design_md` when it exists, else `tokens_css`. Read `references/<page-type>/picks.md` when it exists. When it does not, run the `references` skill first.
2. The brief. Ask six things in one message:
   - who the page is for
   - the one action they must take
   - the feeling in three words
   - two reference sites not already in the picks
   - the success number
   - one thing the page will not change

   When the user is silent on any of these, fill it from the brand pack and say so.

   The success number is one result the runner counts, with today's value and a target, such as `clicks` on the path to the result. Take today's value from the review's `budget.baseline`. Take the target from the user's answer, or from the rival ledger total at the same window. With neither, write "target open". Step 7 of the existing page path writes the chosen target as `budget.target`. If a conversion decision already supplies an approved target, use that number. Never invent a target. The out-of-scope line names what the brief leaves alone, such as the nav or the pricing table.

   Specify, do not describe. Every adjective in the brief becomes a value before any mockup. "Premium" becomes two hex codes and a typeface. "Fast" becomes a duration and an easing. "Clean" becomes one thing per screen. Take each value from the brand's `tokens.css` first, then from the rival windows. An adjective with no value in either stays open as `[TBD]`.
3. The direction note. Write `<design_system or kit>/direction-<page-type>.md`, under 150 words: one style family from the table below, three dial values, the type pairing, the one accent color, how light and dark differ. Reuse an existing note when one exists and the user did not ask for a new direction.
4. Three mockups, three distinct directions, same copy, same brand tokens. When the `imagegen-frontend-web` or `imagegen-frontend-mobile` skill is available, use it. Otherwise write three single-file HTML comps that load `tokens.css` and capture each with `node "${FRONT_END_ROOT}/scripts/shot.js" <file-url> mockups/<page-type>-<n>.png --viewport-only`.
5. The pick page. One `manifest.json` with three rows, `python3 "${FRONT_END_ROOT}/scripts/pick-page.py" manifest.json pick.html --prompt "Say 1, 2, or 3"`, open it in Chrome. One word back.
6. Record the pick. Append one entry to `decisions.md` in the design system folder. Write it at the pick, never later. It has seven fields, in this order:
   - Decision: date, page type, pick number, and what that mockup does.
   - Context: the problem and the limits from the brief.
   - Options: the two mockups not picked, one line each.
   - Evidence: the review finding and its `measured` line, a rival window, or a teardown row. A feeling is not evidence.
   - Reasoning: why this one, with the user's reason in their words.
   - Trade-offs: what the other two did better, and what this pick gives up.
   - Validation plan: the number `verify-ui` will check. It is `budget.target` when the page exists, else the success number from step 2.

   Then hand off: "build to match `mockups/<page-type>-<n>.png`".

## An existing page

Use this path when the page already exists, or when `improve-ui` hands over picked findings. A review ask with nothing picked yet starts with `product-ux` for signed-in tasks and `improve-ui` for public tasks.

1. Today. Take the window screenshots of the picked windows from the review run, `<repo>/.verify/front-end/<run-id>/`, and the visitor's question for each from its `windows.json`. With none, run `scripts/experience.js` first. Today's window is card 0 on the pick page.
2. References. Start with the rival windows at the same step, from `<run-id>/rivals/`. They are the same visitor on a real product. Then Mobbin, for the picked problems only. Run the `references` skill once per problem, and describe the pattern that solves it. A flow's count from Mobbin is screens, never clicks.
3. The method and the teardown. Read these rules in this plugin before anything is drawn: `improve-ui/lenses/feedback.md`, `improve-ui/lenses/errors.md`, `improve-ui/lenses/comfort.md`, the `better-layout` skill for hierarchy, and the `make-interfaces-feel-better` skill for motion.

   Then tear down three real products that solve the same problem. Take each answer from the live flow or its Mobbin flow, never from memory. Write `<repo>/.verify/front-end/<run-id>/design/teardown.md`, a decision table with one row per design decision. Start with question order, progress cue, when the result shows, validation, and the button. Each row says what each product does, then the majority.
4. The brief. Fill the six answers of step 2 from the brand pack, the customer, and the findings. For a review handoff, the success number is the cost the picked windows must reach, the same totals step 7 writes as `budget.target`. Ask nothing when findings were handed over. Add four more: the order of inputs, what the button promises, validation, and transitions. Take each from the teardown's majority. Mark it open when the products split, or when the owner's own sentence says otherwise. Every adjective in the brief becomes a value, as in step 2.
5. Three mockups, three distinct ways to fix the picked problems, in the brand's tokens, with real copy. Each mockup states which rule shaped it: a rule from those files, or a row of the teardown. Save them under `<repo>/.verify/front-end/<run-id>/design/`. Never write under the product source.
6. The pick page. Today, the three mockups, and the references beside them. Each split decision from the teardown gets its own card, by the rules below. One word back.
7. Record the pick as in step 6 of the Steps list, with one more entry for each decision card answer. For each picked finding, write the totals the mockup should reach as `budget.target` in its experience.

## Style families

| Family | Feel | Known examples |
|---|---|---|
| Editorial minimalism | calm neutrals, serif or tight grotesk headlines | Linear, Stripe, Vercel |
| Terminal | monospace, phosphor accent | Warp, Raycast |
| Warm editorial | terracotta, clay, human | Anthropic, Notion |
| Data dense | charts as the hero, saturated palette | PostHog, ClickHouse |
| Cinematic dark | film gradients, motion forward | ElevenLabs, Runway |
| Playful color | high saturation, illustration | Figma, Duolingo |
| Glass | frosted blur, translucency | Apple, Arc |
| Brutalist | hard edges, oversized type | The Verge |

Dials, 1 to 10: layout variance (1 symmetric, 10 asymmetric), motion (1 static, 10 cinematic), density (1 airy, 10 packed).

## Banned by default

Teal accent, purple glow, gradient text, animated status dots, cards inside cards, a colored left rule on every card, a centered hero when layout variance is above 4, one font for everything, placeholder copy, gray image boxes, emoji as icons.

## Feedforward and polish

- Feedforward: show the consequence before the commit. A drop zone highlights as a card nears it, a slider shows its live value, a button is named for its action, and a preview reverts when the pointer leaves.
- Aesthetic-usability: polish the core hero action first, since people forgive friction in what looks good. That same effect masks friction in their stated sentiment, so check polished screens against the measured walk cost, not against how they feel.
- Motion rules for the build (directional easings, shared elements, spatial model) are in [motion.md](motion.md#build-motion-rules).

## Rules

- Real copy in every mockup. Write the headline and the button label before the layout.
- Both themes from the first mockup.
- Motion past CSS, GSAP or a React Bits component, follows `motion.md` in this folder.
- Three means three. One mockup is a guess, not a choice.
- A decision where the research or the teardown splits against the owner's sentence becomes one card on the pick page. Each side names the real products behind it. One word back.
- The three mockups vary on the open decisions, not only on style.
- Run the plain-words count from the `improve-ui` visitor pass on every mockup's copy. A button label with a word outside the customer card's vocabulary fails. An internal name from the brand hand-over is such a word.
