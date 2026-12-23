---
name: boardui
description: "Installs and uses BoardUI, the React 19 and Tailwind CSS v4 design system for dashboards and agent interfaces. Use when the user says \"BoardUI\", \"boardui init\", or \"add a BoardUI component\", when a project has a `boardui.json` or BoardUI's `styles/theme.css` plus `utils/cx.ts`, or when a dashboard, chart card, AI chat, data table, auth screen, or settings page must be built with BoardUI. Covers the CLI install, the stylesheet and font wiring, monorepos, the official agent skill, the MCP server, and the Pro license line."
license: MIT
compatibility: "Requires Node.js and npm for BoardUI installation."
metadata:
  author: "David Ancor"
  version: "0.12.0"
---

# BoardUI

BoardUI is a React design system for dashboards and agent interfaces. Its CLI writes component source files into the project. There is no runtime package to import from.

- Site: https://www.boardui.com
- Installation page: https://www.boardui.com/installation
- Free components: https://github.com/BoardUI/boardui, MIT
- CLI: the `boardui` package on npm, MIT

This file is written in this plugin's own words. It holds the install steps and the rules that stop a broken install. The component catalog is not here. It lives in BoardUI's own skill, which the CLI fetches. See "The official skill" below.

## Before you install

1. Read `package.json`. BoardUI needs React 19 and Tailwind CSS v4. With an older version of either, stop and tell the user which one is old.
2. Read `tsconfig.json`. BoardUI imports through `@/*`. The default is `"paths": { "@/*": ["./*"] }`. Add it when it is missing.
3. Look for `styles/theme.css` and `utils/cx.ts`. When both exist, `init` already ran. Skip to "Add components".
4. Look for a design system the project already has: a tokens file, a `DESIGN.md`, or a `components.json` from shadcn. `init` writes its own theme, type scale, and global styles. Tell the user both systems will be in the project before you run it.

## Install with the CLI

Every command runs in the folder that holds the project's `package.json`.

```bash
npx boardui@latest init --yes
npx boardui@latest add button select date-picker --yes
```

Keep `--yes` on `init` and `add`. An agent shell has no terminal, so without the flag the CLI exits with code 1. With the flag it installs the packages and keeps every file that already exists.

`init` does four things.

1. Installs `react-aria-components`, `tailwind-merge`, `@remixicon/react`, and Tailwind v4.
2. Writes `styles/theme.css`, `styles/typography.css`, `styles/globals.css`, and `utils/cx.ts`.
3. Writes BoardUI's rules for agents into a fenced section of `AGENTS.md` and into `.cursor/rules/boardui.mdc`.
4. Prints the lines to add to the root layout.

| Flag | Command | What it does |
|---|---|---|
| `-y, --yes` | `init`, `add` | Answers every prompt with the default |
| `-o, --overwrite` | `init`, `add` | Replaces files that exist. Never pass it without the user's yes |
| `-d, --dir <dir>` | `init`, `add` | Sets the target folder. The default is the project source root |
| `-p, --path <path>` | `add` | Sets the folder for the component files |
| `-a, --all` | `add` | Adds every component in the registry |
| `--pro` | `init` | Also installs the packages the Pro components use |
| `--postcss` | `init` | Sets up `@tailwindcss/postcss` even when Tailwind already compiles another way |

`init` leaves PostCSS alone when the project already compiles Tailwind v4. That covers `@tailwindcss/turbopack` in create-next-app 16.4 and later, and `@tailwindcss/vite`.

## Wire the stylesheet and the font

`init` does not edit the root layout. Do it by hand, or the page renders unstyled in the system font.

For Next.js, in `app/layout.tsx`:

1. Import `@/styles/globals.css`. Remove the `./globals.css` import that create-next-app wrote.
2. Load Inter from `next/font/google` with `variable: "--font-inter"`, `subsets: ["latin"]`, and `axes: ["opsz"]`.
3. Set the `<html>` class to `${inter.variable} h-full antialiased`. Remove the Geist font classes.

The other three framework guides on the installation page differ in four places.

| Step | Vite | React Router v7 and Remix | Astro |
|---|---|---|---|
| Tailwind v4 | `npm install tailwindcss @tailwindcss/vite`, then add `tailwindcss()` to `plugins` in `vite.config.ts` | The default template already has it | `npx astro add react tailwind` |
| `@/*` alias | `"@/*": ["./src/*"]` with `"baseUrl": "."` in `tsconfig.json` and `tsconfig.app.json`. Also `alias: { "@": path.resolve(__dirname, "./src") }` under `resolve` in `vite.config.ts` | `"@/*": ["./app/*"]` in `tsconfig.json`, beside the template's `~/*` | `"@/*": ["./src/*"]` with `"baseUrl": "."` in `tsconfig.json` |
| `init` and `add` | Run in the project root. Files land in `src/` | Pass `--dir app` to both commands | Run in the project root. Files land in `src/` |
| Stylesheet import | `src/main.tsx`, in place of `./index.css` | `app/root.tsx`, in place of `./app.css` | The frontmatter of `src/layouts/Layout.astro` |

In Astro, a component that reacts to input needs a `client:*` directive, for example `<Button client:load>`.

The page gives a font step for Next.js only. `styles/theme.css` reads the typeface from `--font-inter`. In the other three frameworks, load Inter and set that variable on `<html>`, or the text uses the system font.

For any other framework, set up the `@/*` alias, run `init`, and import the stylesheet.

The installation page also lists a manual install with no CLI. Use it only when the user asks for it.

## Dark mode and the accent colour

- Light is the default. Dark mode turns on with the `dark` class on `<html>`. BoardUI never reads the operating system setting.
- BoardUI saves the visitor's choice in `localStorage` under the key `boardui:theme`. Read that key in a script that runs before hydration. Without it a returning visitor sees a light page first. The installation page has the script for Next.js and for Vite.
- One ramp of eleven variables sets the colour of every button, switch, tab, and focus ring: `--color-accent-50` to `--color-accent-950` in `styles/theme.css`. The default is blue.
- To rebrand, set those eleven variables in a stylesheet that loads after `styles/theme.css`. Write literal `oklch()` values, not `var()` references.

## Add components

```bash
npx boardui@latest list
npx boardui@latest add <name> [more names] --yes
```

- Component names are exact. Read them from `list` or from the official skill's catalog. Do not guess one.
- `add` also writes every component the named one depends on, and installs the missing npm packages.
- Files land under `components/`. Import them through the alias, for example `@/components/base/buttons/button`.
- When the registry has the component, install it. Do not write a copy by hand.

A project that already uses the shadcn CLI can install the same items through it. Add `"@boardui": "https://www.boardui.com/r/{name}.json"` under `registries` in `components.json`. Then add `@boardui/button`.

## Monorepos and custom aliases

Put a `boardui.json` beside the `package.json` of the package that receives the files. Do this before the first install. Changing it later does not move files that are already installed.

For a shared package named `@workspace/ui` in `packages/ui`:

```json
{
  "paths": {
    "components": "src/components",
    "utils": "src/utils",
    "hooks": "src/hooks",
    "styles": "src/styles",
    "lib": "src/lib"
  },
  "aliases": {
    "components": "@workspace/ui/components",
    "utils": "@workspace/ui/utils",
    "hooks": "@workspace/ui/hooks",
    "styles": "@workspace/ui/styles",
    "lib": "@workspace/ui/lib"
  }
}
```

1. Set both a path and an alias for each group you change. Paths stay inside the package.
2. The aliases must already resolve through the package's `exports` or the TypeScript config. BoardUI does not create them.
3. Run `init` and `add` from `packages/ui`, not from the monorepo root.
4. Do not pass `--path` or `--dir` in a project with a `boardui.json`. The CLI reports an error.
5. Install full-page templates into the app that uses them, not into the shared package.

Each app then depends on the UI package and adds two lines to its stylesheet:

```css
@import "@workspace/ui/styles/globals.css";
@source "../../../packages/ui/src";
```

The `@source` path is relative to that stylesheet.

## The official skill

BoardUI publishes its own agent skill: the full component catalog with one usage example each, the token guide, the page recipes, and the motion rules. BoardUI regenerates the catalog from its registry and stamps a version on it. This plugin does not carry a copy. `skills/ATTRIBUTION.md` gives the reason.

Install it into the project you are working in:

```bash
npx boardui@latest skill
```

| Flag | Where the skill lands |
|---|---|
| none | The CLI’s default skill directory in the project |
| `-g, --global` | The CLI’s default user skill directory |
| `-c, --client codex` | `~/.agents/skills/boardui`, which Codex and Gemini read |
| `-p, --path <dir>` | The folder you name |
| `-f, --force` | Overwrites the installed copy. This is the update command |

A session loads skills when it starts, so the new skill is not active in the session that installed it. Read `SKILL.md` and `references/components.md` in the installation directory that the command reports. Tell the user the skill was added to the project.

## The MCP server

The MCP server lets an agent list components, read their source, and install them without a shell.

Register a stdio MCP server named `boardui` in your client. Use command `npx` with arguments `-y`, `boardui@latest`, and `mcp`. Set user scope in the client to share it across projects. Start a new session to load the tools.

- Read tools: `get_started`, `list_components`, `get_component`, `get_usage_examples`, `get_theme`, `get_skill`.
- Write tools: `init_boardui`, `install_components`, `install_rules`, `install_skill`.
- License tools: `activate_license`, `license_status`, `deactivate_license`.

In a monorepo, pass the absolute path of the destination package as `projectDir` to every tool that takes it. Without it, the read tools return the registry's original imports.

## Pro components

Chart cards, most agent components, and the full-page templates are Pro. The official skill's catalog lists them under "Pro components" and "Pro templates". Each Pro install line names the license.

- Without a license key, do not fetch Pro source and do not build a copy of the component. Tell the user the item needs BoardUI Pro and give https://www.boardui.com/pricing.
- With a key, run `npx boardui@latest login <key>` once. After that Pro items install with `add` like free ones.
- In CI, set `BOARDUI_LICENSE_KEY` instead of running `login`.
- Never write the key into a file in the repo.
- The BoardUI License forbids Pro source in a public repository. Check the repo's visibility before you commit a Pro component. The license text is at https://www.boardui.com/license.

## Telemetry

The CLI sends one anonymous event to boardui.com after each successful `init`, `add`, and skill install. An `add` event carries the component names you asked for. The MCP server also reports its tool calls to PostHog. Set `DO_NOT_TRACK=1` or `BOARDUI_TELEMETRY_DISABLED=1` to turn both off.

## After the install

The `AGENTS.md` section that `init` wrote is the full rule set. Read it before you write a page. The five rules that matter most:

1. Colour comes from the semantic tokens, such as `text-text-primary` and `bg-background-primary-default`. No raw palette class and no hex value.
2. Type comes from the composite classes, such as `text-body-medium`. Do not stack size, weight, and line-height classes.
3. Merge classes with `cx()` from `@/utils/cx`.
4. Dark mode comes from the `.dark` class on `<html>`. Do not write a `dark:` colour override.
5. A `table` or `data-table` goes in a module marked `"use client"`. In a server component it renders no columns.

Then run the project's type check and build, and prove the page with the `verify-ui` skill.
