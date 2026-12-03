#!/usr/bin/env python3
"""Build one dark gallery page from a manifest so the user picks with one word.

usage: python3 pick-page.py <manifest.json> <out.html> [--title "Mobbin picks"] [--prompt "Say which to keep"]

manifest.json is a list of rows. Each row: group, n, file, caption, and optionally url.
Rows are grouped by "group" in first-seen order. Each card shows "<group> <n>" so the
user can answer "hero 2 4, pricing 1".
"""
import json
import sys
from html import escape

def main():
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        sys.exit(2)
    manifest, out = args[0], args[1]
    title = args[args.index("--title") + 1] if "--title" in args else "Picks"
    prompt = args[args.index("--prompt") + 1] if "--prompt" in args else 'Say which to keep, for example "hero 2 4, pricing 1".'
    rows = json.load(open(manifest))
    groups = {}
    for r in rows:
        groups.setdefault(r["group"], []).append(r)

    def card(r):
        link = f'<a href="{escape(r["url"])}" target="_blank">source</a>' if r.get("url") else ""
        return (f'<figure><a href="{escape(r["file"])}" target="_blank"><img src="{escape(r["file"])}" loading="lazy"></a>'
                f'<figcaption><b>{escape(str(r["group"]))} {r["n"]}</b> · {escape(str(r.get("caption","")))} {link}</figcaption></figure>')

    sections = "".join(f'<h2>{escape(g)}</h2><div class="grid">{"".join(card(r) for r in rs)}</div>' for g, rs in groups.items())
    html = f'''<!doctype html><html><head><meta charset="utf-8"><title>{escape(title)}</title>
<style>body{{background:#0f1115;color:#e6e6e6;font:15px/1.4 -apple-system,Inter,sans-serif;margin:0;padding:24px}}
h1,h2{{font-weight:600;margin:0 0 12px}}h2{{margin-top:32px;border-top:1px solid #2a2d34;padding-top:16px}}
p{{color:#a0a4ad;max-width:70ch}}.grid{{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}}
figure{{margin:0;background:#171a20;border:1px solid #2a2d34;border-radius:6px;overflow:hidden}}
img{{display:block;width:100%;height:auto}}figcaption{{padding:8px 10px;font-size:13px;color:#c8ccd4}}a{{color:#7fb3ff}}</style></head>
<body><h1>{escape(title)}</h1><p>{escape(prompt)}</p>{sections}</body></html>'''
    open(out, "w").write(html)
    print(json.dumps({"out": out, "groups": {g: len(rs) for g, rs in groups.items()}}))

if __name__ == "__main__":
    main()
