#!/usr/bin/env bash
# Copy items from this repo into the Herdr app's folder.
#   ./install.sh              install everything
#   ./install.sh <name> ...   install only these, and what they require
# Copies, not symlinks: Herdr does not live-reload linked files.
# Files that would change are first saved in ~/.cache/herdr-mods-backup.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
backup="$HOME/.cache/herdr-mods-backup/$(date +%Y%m%d-%H%M%S)"

is_item() { [ -d "$repo/$1/mods" ] || [ -d "$repo/$1/themes" ] || [ -d "$repo/$1/layouts" ]; }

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

# Work out the full list first, so a typo installs nothing. What an item lists in
# its `requires` file goes before it: a layout needs its mods and theme in place.
items=" "
add() {
  local name="$1" need
  case "$name" in
    "" | .* | */* | *" "*) echo "Nothing called \"$name\" to install here." >&2; exit 1 ;;
  esac
  if ! is_item "$name"; then
    echo "Nothing called \"$name\" to install here." >&2
    exit 1
  fi
  case "$items" in *" $name "*) return 0 ;; esac
  if [ -f "$repo/$name/requires" ]; then
    while IFS= read -r need; do
      if [ -n "$need" ]; then add "$need"; fi
    done < "$repo/$name/requires"
  fi
  items="$items$name "
}
for name in "$@"; do add "$name"; done

for name in $items; do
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
  done < <(
    # A layout goes last: Herdr reads it at once, and it names the mods and theme.
    for kind in mods themes layouts; do
      git -C "$repo/$name" -c core.quotePath=false ls-files --cached --others --exclude-standard -- "$kind"
    done
  )

  [ "$changed" = 1 ] || echo "$name: already up to date"
  if [ "$added" = 1 ] && [ -f "$repo/$name/keys.json" ]; then
    echo "$name: to use its shortcuts, add these to $home/keys.json:"
    cat "$repo/$name/keys.json"
  fi
  if [ "$added" = 1 ] && [ -d "$repo/$name/layouts" ]; then
    echo "$name: to switch to it, run: herdr-app do layout.switch --name $name"
  fi
done
