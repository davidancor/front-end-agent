---
name: better-ui
description: "Polishes and improves the UI in your project. Covers concentric border radius, optical alignment, surface depth, contextual icons, hit areas and more."
license: MIT
compatibility: "Requires access to the project source and a browser for visual checks."
metadata:
  author: "David Ancor"
  version: "0.11.0"
---

# UI polish

Read the [customer effort rules](../improve-ui/references/customer-effort.md) before judging or changing the interface. Check attention, familiar symbols, contrast and hit areas. Justify emphasis against the main action.

## Before you start

1. Resolve the brand with the `brand` skill. Read the verify skill and the saved funnel map it hands over.
2. A review ask, such as "suggest ways to improve" or "what is wrong with this page", starts with `product-ux` for signed-in tasks and `improve-ui` for public tasks. It walks the page and sends the polish findings back here.
3. To check a state in a browser, run the saved experiences with `scripts/experience.js`. Do not write a new browser script.
4. Read `design_md` and `tokens_css` from the brand hand-over. Every value in this file yields to a token the guide defines. Name that token in the After column of each finding.

Polish comes from a pile of small details that compound. This skill is the reference for which are worth having and what values they take.

When reviewing, slow the interface down. What feels off at 10% speed is what is subtly wrong at full speed.

Keep the project's component library, tokens and density, and match its motion language except where a rule below prescribes an exact interaction.

Every duration, curve, scale and blur below is a specific value, not a range to approximate. `cubic-bezier(0.2, 0, 0, 1)` is not `cubic-bezier(0.4, 0, 0.2, 1)`, and `0.96` is not `0.95`. Use what is written.

Text wrapping, font rendering, tabular numbers and text spacing belong to `better-typography`. Hit areas, focus, keyboard support, ARIA and reduced motion belong to `better-accessibility`. Grouping, section spacing, breakpoints and spatial RTL belong to `better-layout`.

## Concentric border radius

Outer radius = inner radius + padding. Mismatched radii on nested elements is the most common thing that makes an interface feel off. Radius, shadow and outline recipes are in [surfaces.md](surfaces.md).

## Optical over geometric alignment

When geometric centering looks off, align optically. Buttons with icons, play triangles and asymmetric icons all need a manual nudge.

## Shadows for elevation, borders for structure

Where a border exists only to create depth, prefer layered transparent `box-shadow` values. Keep borders that communicate structure or state: dividers, separators and selected or focus states.

## Interruptible animations

Use CSS transitions for interactive state changes, because they can be interrupted mid-animation. Reserve keyframes for staged sequences that run once.

## Split and stagger enter animations

For an infrequent staged entrance where sequence communicates hierarchy, break the content into semantic chunks and stagger them by ~100ms. Animating one container gets you less for the same cost. Leave high-frequency interactions unstaggered. See [enter-exit.md](enter-exit.md).

## Subtle exit animations

Use a small fixed `translateY` rather than full height. Exits should be softer than enters. Use `ease-out` for both directions.

## Contextual icon animations

Animate icons with `opacity`, `scale` and `blur` rather than toggling visibility. Use exactly these values: scale `0.25` to `1`, opacity `0` to `1`, blur `4px` to `0px`.

With a motion library (`motion` or `framer-motion` in `package.json`), match that package's import path, or nearby imports where both exist. Use `transition: { type: "spring", duration: 0.3, bounce: 0 }`. Bounce is always `0`.

Without one, keep both icons in the DOM with one absolutely positioned, and cross-fade with `cubic-bezier(0.2, 0, 0, 1)`. That gives you enter and exit with no dependency. Both recipes are in [icon-transitions.md](icon-transitions.md).

## Image outlines

Give images a `1px` outline at low opacity for consistent depth. Pure black in light mode (`oklch(0 0 0 / 0.1)`), pure white in dark (`oklch(1 0 0 / 0.1)`). Never a near-black like slate or zinc and never a tinted neutral. A tinted outline picks up the surface underneath and reads as dirt on the image edge.

## Noise on large dark gradients

A large dark gradient can show bands. The color changes in 8-bit steps, and the eye reads each step as an edge. Banding hurts the eyes, so look at the screenshot of the gradient first. Add the fix only when the screenshot shows bands. A layer of noise over the gradient breaks the steps. Use an SVG `feTurbulence` of type `fractalNoise` at about `0.15` opacity with `mix-blend-mode: overlay`, on a layer between the gradient and the content. Compare the screenshot before and after. Overlay changes dark pixels only a little, so tune the opacity from the screenshot. A noise or opacity token in the guide wins over `0.15`. Leave small and light gradients alone.

```css
.gradient { position: relative; isolation: isolate; }
.gradient::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  opacity: 0.15;
  mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
```

`baseFrequency` `0.8` and `numOctaves` `3` are start values. Tune the grain from the screenshot too.

## Scale on press

A `scale(0.96)` on click gives a button tactile feedback. Always `0.96`; anything below `0.95` feels exaggerated. Add a `static` prop to switch it off where motion would distract. See [recipes for CSS, Tailwind and Motion](animations.md#scale-on-press).

## No first-render animation on stateful controls

Use `initial={false}` on `AnimatePresence` to keep enter animations off the first render. Check that it leaves intentional page entrances intact.

## Suppress transitions on theme switch

A theme flip changes color, background, border and shadow on nearly every element at once. Every transition on those properties fires together and the switch smears instead of snapping. Inject `*,*::before,*::after{transition:none !important}`, force a reflow, then remove it on the next frame. See the [recipe](animations.md#suppress-transitions-on-theme-switch).

## Transition only what changes

Always name the exact properties: `transition-property: scale, opacity`. Tailwind's `transition-transform` covers `transform, translate, scale, rotate`.

## Use `will-change` sparingly

Only for `transform`, `opacity` and `filter`, which the GPU can composite. Never `will-change: all`. Add it when you see first-frame stutter, not before. See [performance.md](performance.md).

## Match icon stroke to text weight

An icon next to text carries the text's optical weight: `1.5px` stroke beside regular (400) text, `2px` beside semibold (600). One stroke weight per icon set and one icon library per surface. Sizing and RTL flipping are in [icons.md](icons.md).

## One SVG, recolored per state

Icons use `currentColor` and take hover, selected and disabled states from CSS color and opacity, never from separate assets. Outline is the default variant; fill marks the active state.

## Motion restraint

Give high-frequency interactions instant feedback, or a transition of `150ms` or less on opacity and color. A custom animation there charges its attention cost on every trigger.

Every animated state change also needs a static cue: color, an icon, or a label. Motion is never the only feedback channel.

## Build and polish principles

Short rules; the recipes are linked.

- Directional easings: enter `cubic-bezier(0.16, 1, 0.3, 1)`, exit `cubic-bezier(0.7, 0, 0.84, 0)`, on-screen moves `cubic-bezier(0.65, 0, 0.35, 1)`. `linear` only for spinners, progress, shimmers, marquees. See [animations.md](animations.md#directional-easings).
- Timing follows frequency: hover and press 100 to 150ms, transitions 150 to 300ms, large panels up to ~400ms. See [animations.md](animations.md#timing-and-frequency-of-use).
- Squash and stretch only on playful toggles, likes, and draggable cards. Buttons keep `scale(0.96)`. See [animations.md](animations.md#squash-stretch-anticipation-and-exaggeration).
- Diagonal moves over 40px curve in an arc. See [animations.md](animations.md#moving-in-arcs).
- Drags track the pointer 1:1, and keyframes never drive reversible UI. See [animations.md](animations.md#interruptible-motion-and-direct-manipulation).
- Submit morphs and odometer numbers: [animations.md](animations.md#shape-morphing-and-odometer).
- Tooltip delay, menu aim, and toast stacking: [hover delay](animations.md#hover-delay-and-menu-aim), [toasts](animations.md#toast-stacking).
- Item lists stagger 30 to 60ms, under 300ms total. See [enter-exit.md](enter-exit.md#list-stagger).
- Anchor origin to the trigger and close in half the open time. See [enter-exit.md](enter-exit.md#origin-awareness-and-fast-closing).
- Shared elements, object constancy, spatial model, skeletons: [shared element](enter-exit.md#shared-element-transition), [constancy](enter-exit.md#object-constancy), [spatial model](enter-exit.md#spatial-model), [skeletons](enter-exit.md#skeletons).
- Drag elevation and modal scrim: [drag elevation](surfaces.md#drag-elevation), [scrim](surfaces.md#modal-scrim).

## Before you finish

| Mistake | Fix |
| --- | --- |
| Icons look off-center | Nudge optically with padding, or fix the SVG |
| Jarring staged entrance or exit | Stagger infrequent entrances; keep exits subtle |
| Theme toggle crossfades the whole page | Disable transitions for the swap, force a reflow, restore on the next frame |
| `transition: all` on elements | Specify exact properties |
| First-frame animation stutter | Add `will-change: transform` (sparingly) |
| Hairline icon beside bold text | Match the stroke width to the text weight |
| Visible bands in a large dark gradient | Add the noise layer, then compare screenshots |

## Reporting

**Severity.** `HIGH` breaks an interaction, makes motion unusable, or leaves a state change visible only while the animation runs. `MEDIUM` is a visible inconsistency in surfaces, icons, or motion. `LOW` is isolated polish.

**Verification.** Without a browser: every state the component defines, meaning hover, focus, active, loading and empty, plus motion durations and easings read from the code. With one: walk each state, and replay motion at 10% speed in the browser's Animations panel. Report every check you could not run as `Not verified`.

**Format.** Group findings under the principle each violates, ordered by severity, one row per root cause listing every location it appears in:

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |

`Location` is `path/to/file:line`. `Why` names the principle and the user impact.

End with `Block` when any `HIGH` remains, `Approve` otherwise, leaving the rest in the table as work to do. Never `Approve` coverage you did not inspect. With nothing to report, state "No actionable UI-polish findings" and report verification.
