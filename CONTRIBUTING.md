# Contributing

Use Node.js 22, Python 3.12, and Chrome or Chromium. Install the scripts’ dependencies and the release checker’s test dependencies from the project root:

```sh
npm --prefix scripts ci --no-audit --no-fund
python -m pip install PyYAML pytest
python scripts/release-check.py
python -m pytest scripts/test_release_check.py -q
node scripts/check.js
```

`scripts/release-check.py` validates a clean public checkout. In a checkout that has optional upstream skills or local registry files present, run `python scripts/release-check.py --root <public-checkout>` against an exported tree instead. The unit tests run on any checkout.

If Chromium is outside the standard installation paths, set `CHROME_PATH` to its executable. Ubuntu Snap users can run `CHROME_PATH=/snap/bin/chromium node scripts/check.js`.

When editing a skill, keep its frontmatter compatible with the [Agent Skills specification](https://agentskills.io/specification). Resolve shared scripts from the retained checkout, and link skill resources using relative paths. Use fictional brands, URLs, analytics, and screenshots in fixtures. Include the steps to reproduce a reported UI behavior and identify the OS, browser, and driver you used.

To refresh the synthetic journey image from its checked-in HTML fixture on macOS or Linux, run:

```sh
node scripts/shot.js "file://$PWD/skills/funnels/reference/journey-page-example.html" \
  skills/funnels/reference/journey-page-example.png --width 1440 \
  --viewport-only --selector h1 --regex "Acme Example"
```
