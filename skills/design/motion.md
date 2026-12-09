# Motion past CSS

Read this before a mockup or a build uses scroll motion, pointer effects, or animated text that a CSS transition cannot do. The motion budget in the [animation guide](../better-ui/animations.md) still applies.

## GSAP

- The rules come from the `gsap-skills` plugin. Load `gsap-react` for any React work. Load `gsap-performance` before any effect that follows the pointer, and `gsap-scrolltrigger` before any scroll motion.
- Add `gsap` and `@gsap/react` only when the design needs that motion. Check `package.json` first.
- In React, animate inside `useGSAP` from `@gsap/react` with a `scope` ref. It reverts every tween on unmount.
- An element that follows the pointer moves through `gsap.quickTo`. Never start a new tween on each `pointermove`.
- Wrap every animation in `gsap.matchMedia()` with `(prefers-reduced-motion: no-preference)`. With reduced motion, the page shows the end state.

## React Bits

React Bits installs through the shadcn CLI, so the `shadcn` skill rules apply.

1. The registry. Add `"@react-bits": "https://reactbits.dev/r/{name}.json"` under `registries` in the repo's `components.json`.
2. The variant. Read `package.json`, not `npx shadcn@latest info`. With `tailwindcss` in it, use `<Name>-TS-TW`. Without it, use `<Name>-TS-CSS`. A generated theme stylesheet alone does not establish a Tailwind dependency.
3. The dry run. `npx shadcn@latest add @react-bits/<Name>-TS-CSS --dry-run` lists every file and package before anything is written.
4. The install, without `--dry-run`. Then replace every hard-coded color, font, and radius in the new files with the brand's `tokens_css` variables.

A repo with no `components.json` needs one written by hand. Use the shadcn CLI configuration schema and set `tailwind.config` and `tailwind.css` to empty strings for the plain CSS variant.

## Two rules that always hold

- React Bits is MIT plus the Commons Clause. Install its components into the brand's repo. Never copy its code into this plugin.
- No custom mouse cursor, so no Target Cursor, Blob Cursor, Splash Cursor, Ghost Cursor, or Glow Cursor. `taste-skill` bans them at `SKILL.md:105`. A spotlight, a magnet, or a shape that follows the pointer draws no cursor and passes.

## Build motion rules

The curves, timings, and patterns a mockup or build uses live in the animation guide. Link to them instead of inventing values:

- Directional easings: [animations.md](../better-ui/animations.md#directional-easings).
- Shared element zoom: [enter-exit.md](../better-ui/enter-exit.md#shared-element-transition).
- Spatial model for navigation and sheets: [enter-exit.md](../better-ui/enter-exit.md#spatial-model).
