# Front End Agent

Version 0.14.0 ships 15 skills and 1 agent for mapping customer journeys, reviewing a live interface, designing changes, and verifying them in a browser. A review records the steps a visitor takes, measures their effort, and ties each proposed change to browser evidence.

## Install

Browser workflows need Node.js 22.12 or later and a Chrome or Chromium executable. The mockup pickers also use Python 3, and the visitor review uses `jq`. Use Node.js 22.20 or later for `npx skills add`.

Keep a full checkout so skills installed in another directory can still reach the shared scripts:

```sh
git clone https://github.com/davidancor/front-end-agent.git front-end-agent
export FRONT_END_ROOT="$(cd front-end-agent && pwd)"
npm --prefix "$FRONT_END_ROOT/scripts" ci --no-audit --no-fund
```

Set `FRONT_END_ROOT` to the checkout’s absolute path in the environment that starts your client. On PowerShell, use `$env:FRONT_END_ROOT = (Resolve-Path front-end-agent).Path` after cloning. The browser launcher checks `CHROME_PATH` first, then standard Chrome and Chromium installation paths, then Playwright’s installed Chromium. To install that browser, run `npx playwright-core install chromium` from the checkout’s `scripts/` directory.

### Claude Code

Run these commands in the client:

```text
/plugin marketplace add davidancor/front-end-agent
/plugin install front-end@front-end-agent
```

Use `/front-end:brand` to start or choose the `front-end` agent for work that spans several skills.

### Cursor and Codex

From the project where you want the skills available:

```sh
npx skills add "$FRONT_END_ROOT" --skill '*' -a cursor -a codex
```

Restart your client. In Cursor, select the skill by name. In Codex, invoke it with a name such as `$brand`. You can also ask either client to read the [front-end agent guide](agents/front-end.md) from the checkout.

### Gemini CLI

```sh
gemini extensions install https://github.com/davidancor/front-end-agent.git
```

Restart Gemini CLI and use `/skills list` to see the skills. Start by requesting `brand`. Gemini CLI discovers the skills from the extension’s `skills/` directory. [Gemini CLI extension reference](https://geminicli.com/docs/extensions/reference/)

### npx skills add

To install a subset, select the skill names and the clients you use. Keep the checkout from the first step for the scripts and shared references.

```sh
npx skills add davidancor/front-end-agent --skill brand funnels improve-ui product-ux verify-ui
```

The installer also accepts the local checkout as its source. [Skills installer reference](https://github.com/vercel-labs/skills)

## Configure a project

Copy [brands.example.json](brands.example.json) to `brands.json` in your project, replace the fictional entry, and give `repo` an absolute path. Set unknown fields to `null`. Keep your registry out of public source control.

The `brand` and `kit` skills look for the registry in this order:

1. The path set in `FRONT_END_BRANDS`.
2. `./brands.json` in the project working directory.
3. `~/.config/front-end-agent/brands.json`.

Resolve the project with `brand`. Use `funnels` to save your journeys and browser walks in a project skill such as `verify-acme`. A named review runs `improve-ui`, which generates a board and `handoff.json` under `.verify/front-end/`. Use `design` to mock up selected changes, `kit` to maintain the tokens, and `verify-ui` to rerun saved walks and capture proof. See the [synthetic journey example](skills/funnels/journey-page.md) for the report format.

Use `product-ux` to ask whether a signed-in member can finish a named task. Start with the project's local verification fixtures. The review requires proof for empty, loading, populated, and recoverable-error states before it ranks findings on the shared board.

## Skills

| Original skill | Use it to |
| --- | --- |
| [boardui](skills/boardui/SKILL.md) | Install and use BoardUI components |
| [brand](skills/brand/SKILL.md) | Resolve the project, its design kit, and its evidence |
| [design](skills/design/SKILL.md) | Choose a visual direction and compare mockups |
| [funnels](skills/funnels/SKILL.md) | Map journeys, read every signed-in page and link from a Next.js source, and define runnable walks |
| [kit](skills/kit/SKILL.md) | Build and audit a design kit |
| [product-ux](skills/product-ux/SKILL.md) | Prove a signed-in member can complete a named task |
| [references](skills/references/SKILL.md) | Gather examples and compare rival journeys |
| [teardown](skills/teardown/SKILL.md) | Compare the copy and layout of named pages |
| [verify-ui](skills/verify-ui/SKILL.md) | Rerun browser walks and prove a UI change |

| Adapted skill | Use it to |
| --- | --- |
| [improve-ui](skills/improve-ui/SKILL.md) | Rank evidence-backed UI findings and prepare a handoff |
| [better-ui](skills/better-ui/SKILL.md) | Refine surfaces, alignment, icons, and motion |
| [better-writing](skills/better-writing/SKILL.md) | Improve interface copy and control labels |
| [break](skills/break/SKILL.md) | Stress a component across realistic states |
| [explain-interface](skills/explain-interface/SKILL.md) | Investigate how a page or effect was built |
| [variant](skills/variant/SKILL.md) | Compare several versions of a component |

## Optional installs

Install any of these seven MIT-licensed upstream skills in the project that needs them:

```sh
npx skills add ibelick/ui-skills --skill create-design-md
npx skills add jakubkrehel/skills --skill better-accessibility better-colors better-layout better-typography
npx skills add jakubkrehel/make-interfaces-feel-better --skill make-interfaces-feel-better
npx skills add shadcn/ui --skill shadcn
```

Enable companion plugins through your client if you use them:

| Companion | Use it for |
| --- | --- |
| `pstack` | Project verification conventions |
| `impeccable`, `frontend-design` | Design critique and polish |
| `chrome-devtools-mcp` | Browser inspection, traces, and accessibility |
| `gsap-skills` | GSAP motion |
| `modern-web-guidance` | Web platform APIs and patterns |
| `zero-slop-design` | Design rules and drift checks |

Mobbin can supply design references. Analytics connectors supply visitor observations when configured. The browser runner and local fixtures work without these services.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for local checks. The project is [MIT licensed](LICENSE). Bundled reference and adaptation terms appear in [NOTICE](NOTICE) and [skill attribution](skills/ATTRIBUTION.md).
