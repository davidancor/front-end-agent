#!/bin/bash
# usage: od-link.sh <kit-folder> <brand>
set -eu
kit="$1"
brand="$2"
root="${FRONT_END_OPEN_DESIGN_SYSTEMS:-}"
if [ -z "$root" ]; then
  if [ "$(uname -s)" != Darwin ]; then
    echo "set FRONT_END_OPEN_DESIGN_SYSTEMS to Open Design's design-systems directory" >&2
    exit 1
  fi
  root="$HOME/Library/Application Support/Open Design/namespaces/release-stable/data/design-systems"
fi
if [ ! -f "$kit/DESIGN.md" ]; then
  echo "no DESIGN.md in $kit" >&2
  exit 1
fi
kit="$(cd "$kit" && pwd)"
if [ -e "$root/$brand" ] && [ ! -L "$root/$brand" ]; then
  echo "$root/$brand exists and is not a symlink" >&2
  exit 1
fi
mkdir -p "$root"
ln -sfn "$kit" "$root/$brand"
if [ ! -e "$kit/metadata.json" ]; then
  printf '{\n  "status": "published",\n  "artifactMode": "agent-managed"\n}\n' > "$kit/metadata.json"
fi
echo "linked $root/$brand -> $kit"
