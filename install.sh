#!/usr/bin/env bash
# Copy this repo's themes and mods into the Herdr app's folder.
# Copies, not symlinks: Herdr does not live-reload linked files.
# Files that would change are first saved in ~/.cache/herdr-mods-backup.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
backup="$HOME/.cache/herdr-mods-backup/$(date +%Y%m%d-%H%M%S)"

if [ ! -d "$home" ]; then
  echo "No Herdr folder at $home. Open Herdr once, then run this again." >&2
  exit 1
fi

changed=0
while IFS= read -r file; do
  from="$repo/$file"
  to="$home/$file"
  [ -f "$from" ] || continue
  if [ -f "$to" ] && [ ! -L "$to" ] && cmp -s "$from" "$to"; then continue; fi
  if [ -e "$to" ]; then
    mkdir -p "$backup/$(dirname "$file")"
    cp "$to" "$backup/$file"
    echo "updated $file (old copy in $backup)"
  else
    echo "added $file"
  fi
  mkdir -p "$(dirname "$to")"
  # Swap in one step, so Herdr never sees a missing or half-written file.
  cp "$from" "$to.tmp$$"
  mv -f "$to.tmp$$" "$to"
  changed=1
done < <(git -C "$repo" -c core.quotePath=false ls-files --cached --others --exclude-standard -- themes mods)

[ "$changed" = 1 ] || echo "Already up to date."
