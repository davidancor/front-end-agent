# Attribution

The [public guide](../README.md#skills) lists the eight original skills, six adaptations, and seven upstream skills available as separate installs. The original upstream notices for bundled adaptations and Open Design references are in [NOTICE](../NOTICE).

## Bundled adaptations

`vendored.json` marks these six adaptations with `ours: true`. It also records the upstream hashes of the seven optional installs.

- `improve-ui`, first written by ibelick (MIT). Rewritten on 2026-10-04 around the funnel map, the runner, and five lenses. It keeps the first author's two rules: product source is read-only, and every finding needs proof. `references/plan-template.md` is unchanged.
- `better-ui`, first written by jakubkrehel (MIT). Adds “Before you start” to resolve brand context and [“Noise on large dark gradients”](better-ui/SKILL.md#noise-on-large-dark-gradients) to document the gradient-banding fix.
- `better-writing`, first written by jakubkrehel (MIT). Two steps added on 2026-10-10: answer the reader's question first, then the first-time visitor pass. On 2026-10-19 a section was added: a button in a cancel or delete choice names what the visitor gets.
- `improve-ui`, `better-ui`, and `design` also adapt 58 UX, UI, and motion principles from chasebuilds/ux-motion-principles (MIT): the `ux-motion`, `ui-principles`, and `ui-principles-3` skills. The build and polish principles (directional easings, timing by frequency of use, squash and stretch, arcs, interruptible motion, shape morphing, hover delay, toast stacking, list stagger, origin-aware closing, shared elements, spatial model, drag elevation, scrim) land in `better-ui/animations.md`, `better-ui/enter-exit.md`, and `better-ui/surfaces.md`. Feedforward and aesthetic-usability land in `design/SKILL.md` and `design/motion.md`. The review lenses and runner checks in `improve-ui` apply the rest. Rewritten with this plugin's numbers; where they conflict, the plugin's numbers win. Full license text is in `NOTICE`.
- `break`, `explain-interface`, `variant`, first written by jakubkrehel (MIT). Route review requests to `improve-ui` and use client-neutral setup instructions.

## Ideas, no text copied

- Owl-Listener/designer-skills by MC Dean (MIT). The method in `funnels/funnel-map.md`, the five files in `improve-ui/lenses/`, `improve-ui/visitor.md`, and `improve-ui/rank.md` take their ideas from `heuristic-evaluation`, `ux-writing`, `journey-map`, `empathy-map`, `usability-test-plan`, `experience-map`, `metrics-definition`, `error-handling-ux`, `state-machine`, `feedback-patterns`, `loading-states`, `micro-interaction-spec`, `animation-principles`, `visual-hierarchy`, `typography-scale`, `color-system`, `spacing-system`, `dark-mode-design`, `responsive-design`, `gesture-patterns`, `layout-grid`, `opportunity-framework`, `competitive-analysis`, `design-principles`, and `card-sort-analysis`.
- Owl-Listener/designer-skills by MC Dean (MIT), read again for release 0.7. Each rule was rewritten in this plugin's own words and tied to evidence the runner or the page records. Ideas rewritten, no text copied.
  - In `design`, `kit` with `kit/principles.md`, `kit/spec-sheet.md`, and `kit/token-audit.md`, `funnels`, `references`, `teardown`, `break/scenarios.md`, and `verify-ui`: `design-rationale`, `design-brief`, `design-principles`, `component-spec`, `handoff-spec`, `design-token-audit`, `test-scenario`, `user-persona`, `competitive-analysis`, and `design-qa-checklist`.
  - In the `improve-ui` files and the runner passes: `loading-states`, `animation-principles`, `feedback-patterns`, `micro-interaction-spec`, `error-handling-ux`, `gesture-patterns`, `dark-mode-design`, `visual-hierarchy`, `design-token-audit`, `accessibility-test-plan`, `data-visualization`, `state-machine`, `heuristic-evaluation`, and `jobs-to-be-done`.
- The five finding buckets in `improve-ui/rank.md` follow the issue schema from a prototype review app.
- The book Laws of UX by Jon Yablonski (O'Reilly). The ideas land in `improve-ui/brain.md` and in the lesson lines in the visitor pass, the lenses, `verify-ui`, and `better-writing`. No sentence from the book is copied.

## Tools guide, release 0.7

Ideas from a design tools guide in PDF form. Each rule is written in this plugin's own words. No text or code is copied.

- Danny Stuart, the squint test (page 8). It lands in `improve-ui/lenses/comfort.md`.
- Alena Song, three colour checks (page 11). One loud colour and two quiet ones, 60-30-10 by area. It lands in `improve-ui/lenses/comfort.md`.
- Ania Kubow, the gradient noise fix (page 8). It lands in `better-ui/SKILL.md`.
- Ugoki, "specify, do not describe" (page 11). It lands in step 2 of `design/SKILL.md`.
- Dimensional Drawing (MIT, github.com/enesozturk/dimensional-drawing, page 9). It is the source of the measure style in `kit/spec-sheet.md`.
- Parkinson's law, from the Laws of UX companion set (page 10). It lands in `improve-ui/lenses/effort.md`.

## Not vendored

- `12-principles-of-animation` from raphaelsalaja/skill carries no license file. It was never vendored, and the staging folder that held it was removed on 2026-10-11.
- GSAP source is under the GreenSock standard license. Nothing from it is copied into this plugin.
- The BoardUI agent skill, version 2026.11.14, read on 2026-11-21 from `https://www.boardui.com/r/skill.json`. Its five files carry no license line and are not in the MIT repository `BoardUI/boardui`. Its catalog holds 40 Pro usage examples, and the BoardUI License forbids Pro source in a public repository. `skills/boardui/SKILL.md` is written in this plugin's own words. It tells the agent to run `npx boardui@latest skill`, which fetches the current skill into the project. The `boardui.json` example in it comes from the README of the `boardui` npm package, MIT.

## Removed 2026-10-11

No file in the plugin called these. Each repeated a skill that stays.

- `ui-skills-root`, `baseline-ui`, `fixing-accessibility`, `fixing-metadata`, `fixing-motion-performance` from ibelick/ui-skills.
- `better-interface`, `interface-review` from jakubkrehel/skills. `improve-ui` is the one review entry point.
