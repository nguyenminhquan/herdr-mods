# herdr-mods

My mods and themes for the Herdr desktop app.

| Name | What it is |
|---|---|
| [`grovebox`](grovebox) | Theme: neutral dark gray, with matching panel colors |
| [`better-sidebar`](better-sidebar) | Mod: a fork of [munza's Better Sidebar](https://github.com/munza/herdr-mods) with a Processes tab, folding spaces and "Open in VS Code" ([recipe](better-sidebar/RECIPE.md)). Needs a layout that uses it |
| [`scratchpad`](scratchpad) | Mod: write a message in peace, then send it to an agent ([recipe](scratchpad/RECIPE.md)) |

## Install with your agent

Give your agent this prompt, with the name of the folder you want:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/nguyenminhquan/herdr-mods/tree/main/<name>
```

For a theme, say "theme" instead of "mod".

## Install with the script

Open Herdr once first, then:

```bash
git clone https://github.com/nguyenminhquan/herdr-mods.git
cd herdr-mods
./install.sh               # everything
./install.sh scratchpad    # or only some
```

Themes appear in Herdr's theme menu. If a mod has shortcuts, the script prints
them for you to add to `~/.config/herdr-app/keys.json`; it doesn't edit that file.

To update, run `git pull && ./install.sh`. A file that would be replaced is first
saved in `~/.cache/herdr-mods-backup`. The script never deletes anything.

## Layout of this repo

Each item has its own folder, and what's inside mirrors `~/.config/herdr-app`:

```text
<name>/
  RECIPE.md        how to rebuild it (mods and layouts)
  preview.png
  keys.json        only this item's shortcuts
  mods/<name>/
  themes/<name>.json
  tests/           if it has any: node --test <name>/tests/*
```

Edit files here and run `./install.sh`. The script copies files because Herdr
doesn't live-reload symlinks.

`better-sidebar` is under the Apache License 2.0; see its `LICENSE` and `NOTICE`.
