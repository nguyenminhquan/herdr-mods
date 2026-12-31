#!/usr/bin/env bash
# Copy items from this repo into the Herdr app's folder.
#   ./install.sh              install everything
#   ./install.sh <name> ...   install only these
# Copies, not symlinks: Herdr does not live-reload linked files.
# Files that would change are first saved in ~/.cache/herdr-mods-backup.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
backup="$HOME/.cache/herdr-mods-backup/$(date +%Y%m%d-%H%M%S)"

is_item() { [ -d "$repo/$1/mods" ] || [ -d "$repo/$1/themes" ]; }

if [ ! -d "$home" ]; then
  echo "No Herdr folder at $home. Open Herdr once, then run this again." >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  for dir in "$repo"/*/; do
    name="$(basename "$dir")"
    if is_item "$name"; then set -- "$@" "$name"; fi
  done
fi

# Check every name first, so a typo installs nothing.
for name in "$@"; do
  case "$name" in
    "" | .* | */*) valid=0 ;;
    *) if is_item "$name"; then valid=1; else valid=0; fi ;;
  esac
  if [ "$valid" = 0 ]; then
    echo "Nothing called \"$name\" to install here." >&2
    exit 1
  fi
done

for name in "$@"; do
  changed=0
  added=0
  while IFS= read -r file; do
    from="$repo/$name/$file"
    to="$home/$file"
    [ -f "$from" ] || continue
    if [ -f "$to" ] && [ ! -L "$to" ] && cmp -s "$from" "$to"; then continue; fi
    if [ -e "$to" ]; then
      mkdir -p "$backup/$(dirname "$file")"
      cp "$to" "$backup/$file"
      echo "$name: updated $file (old copy in $backup)"
    else
      echo "$name: added $file"
      added=1
    fi
    mkdir -p "$(dirname "$to")"
    # Swap in one step, so Herdr never sees a missing or half-written file.
    cp "$from" "$to.tmp$$"
    mv -f "$to.tmp$$" "$to"
    changed=1
  done < <(git -C "$repo/$name" -c core.quotePath=false ls-files --cached --others --exclude-standard -- mods themes)

  [ "$changed" = 1 ] || echo "$name: already up to date"
  if [ "$added" = 1 ] && [ -f "$repo/$name/keys.json" ]; then
    echo "$name: to use its shortcuts, add these to $home/keys.json:"
    cat "$repo/$name/keys.json"
  fi
done
